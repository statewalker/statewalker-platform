// Keeping a page or a text as a file, and reading a kept page again. Each is asked by a person (the
// menus, then a dialog) or by an agent, whose policy asks its person before it writes: nothing here
// reads the network by itself.

import {
  Access,
  type ArgsOf,
  CommandFailure,
  type CommandToken,
  type Ctx,
  childUri,
  command,
  fail,
  parentUri,
  type ResultOf,
  shownPath,
} from "@statewalker/core.sdk";
import {
  FileSelection,
  OpenResource,
  ReadFile,
  StatFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import {
  AddPage,
  AddText,
  ID,
  MAX_PIECE,
  MAX_TOLD,
  type PageChanges,
  PageSource,
  ReadAgain,
} from "./api.js";
import { changesOf, fileOf, headingAt, isEdited, keptOf, nameFor, withLines } from "./kept.js";
import { PageProblem, type ReadPage, readPage } from "./read.js";

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyToken = CommandToken<any, any, any>;

/** An error of the command that runs into it, by its code. */
class Refusal extends PageProblem {}

/** `run`, what it runs into answered as `token`'s declared errors: its own, and those of the files
 * commands it runs. */
const answering =
  <K extends AnyToken>(token: K, run: (ctx: Ctx, input: ArgsOf<K>) => Promise<ResultOf<K>>) =>
  async (ctx: Ctx, input: ArgsOf<K>): Promise<ResultOf<K>> => {
    try {
      return await run(ctx, input);
    } catch (e) {
      const known = e instanceof PageProblem || e instanceof CommandFailure ? e : undefined;
      if (known && token.errors && known.code in token.errors)
        return fail(token as never, known.code as never, known.data as never);
      throw e;
    }
  };

const cancelled = { cancelled: true as const };

/** Asks the caller's person; refused when no page can show it. */
async function ask(ctx: Ctx, spec: DialogSpec) {
  try {
    return await ctx.get(Workbench).ask(spec);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("unavailable"))
      throw new Refusal("unavailable", { title: spec.title });
    throw e;
  }
}

/** The folder a new file goes to: the one given, else the one chosen in the explorer (a file's is
 * the one it is in), else the first project's. The caller may write there. */
async function folderFor(ctx: Ctx, given: string | undefined): Promise<string> {
  const selection = ctx.workspace.getFor(FileSelection, ctx.caller);
  const picked =
    given ??
    (await selection?.selection())?.[0] ??
    (await selection?.folder()) ??
    ctx.workspace.storages()[0]?.root;
  if (!picked) throw new Refusal("no-folder", {});
  const uri = picked.replace(/\/+$/, "");
  let folder = uri;
  // a project's root is a folder of no other
  if (ctx.workspace.storages().every(({ root }) => root !== uri)) {
    const at = await ctx.command(StatFile)({ uri });
    if (!at.exists || at.kind !== "directory") {
      if (given || !at.exists) throw new Refusal("not-a-folder", { uri });
      folder = parentUri(uri);
    }
  }
  ctx.get(Access).assert(childUri(folder, "page.md"), "write", ctx);
  return folder;
}

/** What the file at `uri` says; undefined when there is none. */
async function textAt(ctx: Ctx, uri: string): Promise<string | undefined> {
  const at = await ctx.command(StatFile)({ uri });
  return at.exists ? ((await ctx.command(ReadFile)({ uri })).text ?? "") : undefined;
}

/** The address of a new file for `title`: a name nothing has, or that of the same page kept there
 * before and not edited since. */
async function placeFor(ctx: Ctx, folder: string, title: string, address?: string) {
  const name = nameFor(title);
  for (let i = 1; ; i++) {
    const uri = childUri(folder, `${name}${i > 1 ? ` ${i}` : ""}.md`);
    const at = await ctx.command(StatFile)({ uri });
    if (!at.exists) return uri;
    if (!address || at.kind !== "file") continue;
    const kept = keptOf((await textAt(ctx, uri)) ?? "");
    if (kept?.address === address && !isEdited(kept)) return uri;
  }
}

/** Reads a page, telling the person who waits for it. */
async function reading(ctx: Ctx, address: string): Promise<ReadPage> {
  const source = ctx.workspace.require(PageSource);
  if (!ctx.page) return readPage(source, address);
  const bench = ctx.get(Workbench);
  const user = userOf(ctx);
  const key = `${ID}/reading/${address}`;
  bench.notify("info", await ctx.t("reading", "Reading {address}…", { address }), {
    key,
    ...(user ? { user } : {}),
  });
  try {
    return await readPage(source, address);
  } finally {
    bench.withdraw(key, user);
  }
}
const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

const pageFile = (page: ReadPage) =>
  fileOf(
    {
      title: page.title,
      address: page.address,
      author: page.author,
      site: page.site,
      published: page.published,
      read: new Date().toISOString(),
    },
    page.markdown,
  );

/** Where a dialog says the new file goes. */
const inFolder = (ctx: Ctx, folder: string) =>
  ctx.t("into", "In {folder}", { folder: shownPath(folder) });

/** Asks for the address of a page until one is read; undefined when the person gave up. */
async function askedPage(ctx: Ctx, folder: string): Promise<ReadPage | undefined> {
  let address = "";
  let problem: string | undefined;
  for (;;) {
    const answer = await ask(ctx, {
      title: await ctx.t("page.title", "Add a Web Page"),
      message: [
        await ctx.t(
          "page.message",
          "The page's main text is kept as a Markdown file, with its address and the date.",
        ),
        await inFolder(ctx, folder),
      ].join("\n\n"),
      ...(problem ? { problem } : {}),
      inputs: [
        {
          name: "address",
          label: await ctx.t("page.address", "Address"),
          placeholder: "https://…",
          value: address,
          required: true,
        },
      ],
      choices: [
        { id: "ok", label: await ctx.t("dialog.add", "Add"), variant: "primary" },
        { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice !== "ok") return undefined;
    address = String(answer.values.address ?? "").trim();
    try {
      return await reading(ctx, address);
    } catch (e) {
      if (!(e instanceof PageProblem)) throw e;
      const said = (AddPage.errors as Record<string, { description?: string }>)[e.code];
      problem = await ctx.t(`error.${e.code}`, said?.description ?? e.message, e.data);
    }
  }
}

/** The first line of a text, as its title. */
const firstLine = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/^[\s#>*-]+/, "").trim())
    .find(Boolean)
    ?.slice(0, 100);

export const commands = () => [
  command(
    AddPage,
    answering(AddPage, async (ctx, { address, folder }) => {
      const into = await folderFor(ctx, folder);
      const page = address === undefined ? await askedPage(ctx, into) : await reading(ctx, address);
      if (!page) return cancelled;
      const uri = await placeFor(ctx, into, page.title, page.address);
      await ctx.command(WriteFile)({ uri, text: pageFile(page) });
      if (address === undefined) await ctx.command(OpenResource)({ uri });
      return { uri, title: page.title, length: page.markdown.length };
    }),
    { menu: { menu: "file", group: "new", title: "Add a Web Page…", icon: "globe" } },
  ),

  command(
    AddText,
    answering(AddText, async (ctx, given) => {
      const into = await folderFor(ctx, given.folder);
      let { text, title } = given;
      const asked = text === undefined;
      if (text === undefined) {
        const answer = await ask(ctx, {
          title: await ctx.t("text.title", "Add Pasted Text"),
          message: await inFolder(ctx, into),
          inputs: [
            {
              name: "text",
              label: await ctx.t("text.text", "Text"),
              type: "multiline",
              required: true,
            },
            {
              name: "title",
              label: await ctx.t("text.name", "Title"),
              value: title ?? "",
              help: await ctx.t("text.nameHelp", "The text's first line when empty"),
            },
          ],
          choices: [
            { id: "ok", label: await ctx.t("dialog.add", "Add"), variant: "primary" },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "ok") return cancelled;
        text = String(answer.values.text ?? "");
        title = String(answer.values.title ?? "");
      }
      const body = text.replace(/\r\n?/g, "\n").trim();
      if (!body) return fail(AddText, "empty", {});
      const name = title?.replace(/\s+/g, " ").trim() || firstLine(body) || "Untitled";
      // a title the text begins with, as a heading or a line apart, is written once
      const [first = "", second, ...others] = body.split("\n");
      const own =
        headingAt(body) ??
        (second?.trim() === "" ? { title: first.trimEnd(), rest: others.join("\n") } : undefined);
      const uri = await placeFor(ctx, into, name);
      await ctx.command(WriteFile)({
        uri,
        text: fileOf(
          { title: name, added: new Date().toISOString() },
          withLines(own?.title === name ? own.rest : body),
        ),
      });
      if (asked) await ctx.command(OpenResource)({ uri });
      return { uri, title: name, length: body.length };
    }),
    { menu: { menu: "file", group: "new", title: "Add Pasted Text…", icon: "clipboard-paste" } },
  ),

  command(
    ReadAgain,
    answering(ReadAgain, async (ctx, { uri, replace }) => {
      const keptNow = async () => {
        const at = await ctx.command(StatFile)({ uri });
        const file = at.exists && at.kind === "file" ? await textAt(ctx, uri) : undefined;
        const kept = file === undefined ? undefined : keptOf(file);
        return kept && file !== undefined ? { ...kept, file } : fail(ReadAgain, "no-page", { uri });
      };
      let kept = await keptNow();
      ctx.get(Access).assert(uri, "write", ctx);
      const page = await reading(ctx, kept.address);
      const text = pageFile(page);
      const now = keptOf(text)?.body ?? "";
      // someone may have written in the file while the page was read, or while they were asked: what
      // is replaced is what it holds now, and what they said yes to
      let agreed: string | undefined;
      for (;;) {
        kept = await keptNow();
        if (kept.body === now || !isEdited(kept) || replace || kept.file === agreed) break;
        // (a caller with no page says it in its arguments)
        if (!ctx.page) return fail(ReadAgain, "edited", { uri });
        const answer = await ask(ctx, {
          title: await ctx.t("edited.title", "Replace your changes?"),
          message: await ctx.t(
            "edited.message",
            "{title} was edited since the page was read. Reading it again replaces its text.",
            { title: kept.title },
          ),
          choices: [
            {
              id: "replace",
              label: await ctx.t("edited.replace", "Replace"),
              variant: "destructive",
            },
            { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "replace") return cancelled;
        agreed = kept.file;
      }
      const { added, removed } = changesOf(kept.body, now);
      const changed = kept.body !== now;
      // the same page leaves the file as it is: what is made from it stays up to date
      if (changed) await ctx.command(WriteFile)({ uri, text });
      const told = (pieces: string[]) =>
        pieces
          .slice(0, MAX_TOLD)
          .map((p) => (p.length > MAX_PIECE ? `${p.slice(0, MAX_PIECE - 1)}…` : p));
      const changes: PageChanges = {
        uri,
        title: page.title,
        changed,
        added: told(added),
        removed: told(removed),
        addedCount: added.length,
        removedCount: removed.length,
      };
      if (ctx.page) await tell(ctx, changes);
      return changes;
    }),
  ),
];

/** Tells the person who asked what changed. */
async function tell(ctx: Ctx, { title, changed, addedCount, removedCount }: PageChanges) {
  const user = userOf(ctx);
  ctx.get(Workbench).notify(
    changed ? "success" : "info",
    changed
      ? await ctx.t("again.changed", "{title}: paragraphs added: {added}, removed: {removed}", {
          title,
          added: addedCount,
          removed: removedCount,
        })
      : await ctx.t("again.same", "{title} has not changed", { title }),
    user ? { user } : {},
  );
}
