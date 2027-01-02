// What the commands share: each is given what it takes, or asks the person who started it from a
// menu; then the files are worked on (files.ts), and who waits is told.

import {
  type ArgsOf,
  type CommandToken,
  type Ctx,
  fail,
  nameOf,
  type ResultOf,
  shownPath,
} from "@statewalker/core.sdk";
import { FileContent, FileSelection, OpenResource } from "@statewalker/system.files/api";
import { type DialogInput, type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";
import { known, type Pdf, Refusing, run, withFreeName } from "./files.js";
import type { Piece, Report, Task } from "./job.js";

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyToken = CommandToken<any, any, any>;

/** `its`, what it runs into answered as `token`'s declared errors. */
export const answering =
  <K extends AnyToken>(token: K, its: (ctx: Ctx, input: ArgsOf<K>) => Promise<ResultOf<K>>) =>
  async (ctx: Ctx, input: ArgsOf<K>): Promise<ResultOf<K>> => {
    try {
      return await its(ctx, input);
    } catch (e) {
      const why = known(e);
      if (why && token.errors && why.code in token.errors)
        return fail(token as never, why.code as never, why.data as never);
      throw e;
    }
  };

export const cancelled = { cancelled: true };

/** The files of a kind, PDFs when none is named, that the person chose in the explorer. */
export async function selected(
  ctx: Ctx,
  kind = /\.pdf$/i,
  none = "no-selection",
): Promise<string[]> {
  const uris = (await ctx.workspace.getFor(FileSelection, ctx.caller)?.selection()) ?? [];
  const its = uris.filter((uri) => kind.test(uri));
  if (!its.length) throw new Refusing(none);
  return its;
}

/** The calls a person answered a dialog of: they wait for what comes of it, whether the page named
 * itself (a menu of the page's own) or not (a viewer's, which runs the command alone). */
const answered = new WeakSet<Ctx>();

const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

/** Asks until `take` is content with the answer: what it throws is said over the form. Undefined when
 * the person gave up. */
export async function asking<T>(
  ctx: Ctx,
  token: AnyToken,
  spec: { title: string; message: string; ok: string; inputs: DialogInput[] },
  take: (values: Record<string, string>) => Promise<T>,
): Promise<T | undefined> {
  const user = userOf(ctx);
  let { inputs } = spec;
  let problem: string | undefined;
  for (;;) {
    const dialog: DialogSpec = {
      ...(user ? { answeredBy: user } : {}),
      title: spec.title,
      message: spec.message,
      ...(problem ? { problem } : {}),
      inputs,
      choices: [
        { id: "ok", label: spec.ok, variant: "primary" },
        { id: "cancel", label: await ctx.t("cancel", "Cancel") },
      ],
    };
    const { choice, values } = await ctx
      .get(Workbench)
      .ask(dialog)
      .catch((e) => {
        if (e instanceof Error && e.message.startsWith("unavailable"))
          throw new Refusing("unavailable", { title: spec.title });
        throw e;
      });
    if (choice !== "ok") return undefined;
    answered.add(ctx);
    const secret = new Set(inputs.flatMap((i) => (i.type === "password" ? [i.name] : [])));
    const given = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, secret.has(k) ? String(v) : String(v).trim()]),
    );
    try {
      return await take(given);
    } catch (e) {
      const why = known(e);
      if (!why) throw e;
      const said = (token.errors as Record<string, { description?: string }> | undefined)?.[
        why.code
      ]?.description;
      problem = await ctx.t(`error.${why.code}`, said ?? why.code, why.data);
      // a password is typed again: it is never sent back to a page
      inputs = inputs.map((input) =>
        secret.has(input.name) ? input : { ...input, value: values[input.name] ?? "" },
      );
    }
  }
}

/** Runs `work`, the person who waits told of it and of what came out. */
async function telling<T>(
  ctx: Ctx,
  work: () => Promise<T>,
  done: (made: T) => Promise<{ text: string; open: string; level?: "warning" }>,
): Promise<T> {
  if (!ctx.page && !answered.has(ctx)) return work();
  const bench = ctx.get(Workbench);
  const user = userOf(ctx);
  const key = `${ID}/working/${crypto.randomUUID()}`;
  const to = user ? { user } : {};
  bench.notify("info", await ctx.t("working", "Working on the PDF…"), { key, ...to });
  let made: T;
  try {
    made = await work();
  } finally {
    bench.withdraw(key, user);
  }
  const { text, open, level = "success" } = await done(made);
  bench.notify(level, text, {
    ...to,
    actions: [
      { label: await ctx.t("open", "Open"), command: OpenResource.id, args: { uri: open } },
    ],
  });
  return made;
}

/** A name given for a file, without its extension. */
export const stemOf = (name: string | undefined) =>
  name
    ?.trim()
    .replace(/\.pdf$/i, "")
    .trim();

interface MadeFile {
  uri: string;
  pages: number;
  size: number;
  report?: Report;
}
/** One new file made of `pdfs`, and its size; `said` is what the person is told of it. */
export const makeFile = (
  ctx: Ctx,
  pdfs: Pdf[],
  task: Task,
  folder: string,
  stem: string,
  said: (made: MadeFile) => Promise<string | { text: string; level?: "warning" }>,
) =>
  telling(
    ctx,
    async () => {
      let made: MadeFile = { uri: "", pages: 0, size: 0 };
      await run(ctx, pdfs, task, ({ count, report }, write, size) =>
        // found once the file is there: another may have taken a name while it was made
        withFreeName(ctx, folder, stem, ".pdf", async (uri) => {
          await write(uri);
          made = { uri, pages: count, size, ...(report ? { report } : {}) };
        }),
      );
      return made;
    },
    async (made) => {
      const its = await said(made);
      return { ...(typeof its === "string" ? { text: its } : its), open: made.uri };
    },
  );

/** As makeFile: the person is told its pages. */
export async function makeOne(ctx: Ctx, pdfs: Pdf[], task: Task, folder: string, stem: string) {
  const { uri, pages } = await makeFile(ctx, pdfs, task, folder, stem, ({ uri, pages }) =>
    ctx.t("made", pages === 1 ? "{name} has 1 page" : "{name} has {pages} pages", {
      name: nameOf(uri),
      pages,
    }),
  );
  return { uri, pages };
}

/** The names of several files in a list, each told from the others. */
export function labelsOf(pdfs: readonly Pdf[]): string[] {
  const often = new Map<string, number>();
  for (const { name } of pdfs) often.set(name, (often.get(name) ?? 0) + 1);
  return pdfs.map(({ name, uri }) => ((often.get(name) ?? 0) > 1 ? shownPath(uri) : name));
}

/** The files a person left in the list, one a line, in its order. */
export const listed = (lines: string | undefined, labels: string[], pdfs: readonly Pdf[]) =>
  (lines ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const pdf = pdfs[labels.indexOf(line)];
      if (!pdf) throw new Refusing("not-found", { uri: line });
      return pdf;
    });

export const pagesOf = async (ctx: Ctx, pdf: Pdf) => {
  const count = await run(ctx, [pdf], { do: "count" });
  return {
    count,
    message: await ctx.t("has", count === 1 ? "{name}: 1 page" : "{name}: {count} pages", {
      name: pdf.name,
      count,
    }),
  };
};

/** A new folder in `parent` with a file for each part that `task` makes of `pdf`. `name`: how a file of
 * one page is called, and one of several. */
export const makeFolder = (
  ctx: Ctx,
  pdf: Pdf,
  task: Task,
  {
    parent,
    stem,
    name: [page, pages],
    extension,
  }: { parent: string; stem: string; name: [string, string]; extension: string },
) =>
  telling(
    ctx,
    async () => {
      const files: { uri: string; pages: number }[] = [];
      let folder = "";
      const count = await run(ctx, [pdf], { do: "count" });
      try {
        await run(ctx, [pdf], task, (piece, write) => {
          const name = partName(piece, String(count).length);
          const own = (piece.count === 1 ? page : pages).replace("{pages}", () => name);
          const into = (its: string) =>
            withFreeName(ctx, its, own, extension, async (uri) => {
              folder = its;
              await write(uri);
              files.push({ uri, pages: piece.count });
            });
          // the first file makes the folder
          return folder ? into(folder) : withFreeName(ctx, parent, stem, "", into);
        });
      } catch (e) {
        if (folder) await removeEmpty(ctx, folder);
        throw e;
      }
      return { folder, files };
    },
    async ({ folder, files }) => ({
      text: await ctx.t("split.made", "Files made: {count}, in {folder}", {
        count: files.length,
        folder: nameOf(folder),
      }),
      open: folder,
    }),
  );

/** The pages of a part as its file's name has them, so that the files stand in their order. */
function partName({ pages, count }: Piece, digits: number) {
  // a range that goes backwards is written page by page
  const numbers = pages.match(/\d+/g) ?? [];
  const [first = "", last = ""] = [numbers[0], numbers.at(-1)];
  return count === 1 ? first.padStart(digits, "0") : `${first.padStart(digits, "0")}-${last}`;
}

/** A folder made for files that were not made. */
async function removeEmpty(ctx: Ctx, uri: string) {
  const { files, path } = ctx.workspace.resource(uri).require(FileContent);
  try {
    for await (const _ of files.list(path)) return;
    await files.remove(path);
  } catch {
    // there was none
  }
}
