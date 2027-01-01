// The commands. Each is given what it takes, or asks the person who started it from a menu; then the
// files are worked on (files.ts), and who waits is told.

import {
  type ArgsOf,
  type CommandToken,
  type Ctx,
  command,
  fail,
  nameOf,
  type ResultOf,
  shownPath,
} from "@statewalker/core.sdk";
import { FileContent, FileSelection, OpenResource } from "@statewalker/system.files/api";
import { type DialogInput, type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import { ArrangePages, ID, MergePdfs, SplitPdf } from "./api.js";
import { folderFor, known, type Pdf, pdfsAt, Refusing, run, withFreeName } from "./files.js";
import type { Piece, Task } from "./job.js";

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyToken = CommandToken<any, any, any>;

/** `its`, what it runs into answered as `token`'s declared errors. */
const answering =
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

const isPdf = (uri: string) => /\.pdf$/i.test(uri);
const cancelled = { cancelled: true };

/** The PDFs the person chose in the explorer. */
async function selected(ctx: Ctx): Promise<string[]> {
  const uris = (await ctx.workspace.getFor(FileSelection, ctx.caller)?.selection()) ?? [];
  const pdfs = uris.filter(isPdf);
  if (!pdfs.length) throw new Refusing("no-selection");
  return pdfs;
}

const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

/** Asks until `take` is content with the answer: what it throws is said over the form. Undefined when
 * the person gave up. */
async function asking<T>(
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
    const given = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v).trim()]));
    try {
      return await take(given);
    } catch (e) {
      const why = known(e);
      if (!why) throw e;
      const said = (token.errors as Record<string, { description?: string }> | undefined)?.[
        why.code
      ]?.description;
      problem = await ctx.t(`error.${why.code}`, said ?? why.code, why.data);
      inputs = inputs.map((input) => ({ ...input, value: given[input.name] ?? "" }));
    }
  }
}

/** Runs `work`, the person who waits told of it and of what came out. */
async function telling<T>(
  ctx: Ctx,
  work: () => Promise<T>,
  done: (made: T) => Promise<{ text: string; open: string }>,
): Promise<T> {
  if (!ctx.page) return work();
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
  const { text, open } = await done(made);
  bench.notify("success", text, {
    ...to,
    actions: [
      { label: await ctx.t("open", "Open"), command: OpenResource.id, args: { uri: open } },
    ],
  });
  return made;
}

/** A name given for a file, without its extension. */
const stemOf = (name: string | undefined) =>
  name
    ?.trim()
    .replace(/\.pdf$/i, "")
    .trim();

/** One new file made of `pdfs`. */
const makeOne = (ctx: Ctx, pdfs: Pdf[], task: Task, folder: string, stem: string) =>
  telling(
    ctx,
    async () => {
      let made = { uri: "", pages: 0 };
      await run(ctx, pdfs, task, ({ count }, write) =>
        // found once the file is there: another may have taken a name while it was made
        withFreeName(ctx, folder, stem, ".pdf", async (uri) => {
          await write(uri);
          made = { uri, pages: count };
        }),
      );
      return made;
    },
    async ({ uri, pages }) => ({
      text: await ctx.t("made", pages === 1 ? "{name} has 1 page" : "{name} has {pages} pages", {
        name: nameOf(uri),
        pages,
      }),
      open: uri,
    }),
  );

/** The names of several files in a list, each told from the others. */
function labelsOf(pdfs: readonly Pdf[]): string[] {
  const often = new Map<string, number>();
  for (const { name } of pdfs) often.set(name, (often.get(name) ?? 0) + 1);
  return pdfs.map(({ name, uri }) => ((often.get(name) ?? 0) > 1 ? shownPath(uri) : name));
}

const pagesOf = async (ctx: Ctx, pdf: Pdf) => {
  const count = await run(ctx, [pdf], { do: "count" });
  return {
    count,
    message: await ctx.t("has", count === 1 ? "{name}: 1 page" : "{name}: {count} pages", {
      name: pdf.name,
      count,
    }),
  };
};

const merge = command(
  MergePdfs,
  answering(MergePdfs, async (ctx, { files, name, folder, choose }) => {
    const uris = files ?? (await selected(ctx));
    if (uris.length < 2) return fail(MergePdfs, "one-file", {});
    const pdfs = await pdfsAt(ctx, uris);
    const first = pdfs[0] as Pdf;
    const into = await folderFor(ctx, first, folder);
    const own = await ctx.t("merged", "{name}, merged", { name: first.short });
    const make = (its: Pdf[], stem: string) =>
      makeOne(ctx, its, { do: "merge", names: its.map((p) => p.stem) }, into, stem || own);
    if (!choose) return make(pdfs, stemOf(name) ?? "");
    const labels = labelsOf(pdfs);
    const made = await asking(
      ctx,
      MergePdfs,
      {
        title: await ctx.t("merge.title", "Merge PDFs"),
        message: await ctx.t("into", "The new file goes to {folder}", { folder: shownPath(into) }),
        ok: await ctx.t("merge.ok", "Merge"),
        inputs: [
          {
            name: "files",
            label: await ctx.t("merge.files", "Files, one a line"),
            type: "multiline",
            value: labels.join("\n"),
            required: true,
            help: await ctx.t(
              "merge.help",
              "They are joined from the first line to the last: move a line to move its file, remove it to leave the file out.",
            ),
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      async (values) => {
        const its = (values.files ?? "")
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const pdf = pdfs[labels.indexOf(line)];
            if (!pdf) throw new Refusing("not-found", { uri: line });
            return pdf;
          });
        if (its.length < 2) throw new Refusing("one-file");
        return make(its, stemOf(values.name) ?? "");
      },
    );
    return made ?? cancelled;
  }),
);

const split = command(
  SplitPdf,
  answering(SplitPdf, async (ctx, { file, every, ranges, folder, choose }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const parent = await folderFor(ctx, pdf, folder);
    const stem = await ctx.t("split", "{name}, split", { name: pdf.short });
    const page = await ctx.t("split.page", "{name}, page {pages}", { name: pdf.short });
    const pages = await ctx.t("split.pages", "{name}, pages {pages}", { name: pdf.short });
    const make = (task: Task) =>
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
                withFreeName(ctx, its, own, ".pdf", async (uri) => {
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
    if (!choose) return make({ do: "split", ...(ranges ? { ranges } : { every: every ?? 1 }) });
    const { message } = await pagesOf(ctx, pdf);
    const made = await asking(
      ctx,
      SplitPdf,
      {
        title: await ctx.t("split.title", "Split a PDF"),
        message,
        ok: await ctx.t("split.ok", "Split"),
        inputs: [
          {
            name: "every",
            label: await ctx.t("split.every", "Pages in each file"),
            value: String(every ?? 1),
          },
          {
            name: "ranges",
            label: await ctx.t("split.ranges", "Or the pages of each file"),
            value: ranges ?? "",
            placeholder: "1-3, 4-10, 11-",
            help: await ctx.t(
              "split.help",
              "Each part between commas becomes a file. They go to a new folder beside the PDF.",
            ),
          },
        ],
      },
      async (values) => {
        if (values.ranges) return make({ do: "split", ranges: values.ranges });
        const every = Number(values.every || 1);
        if (!Number.isInteger(every) || every < 1)
          throw new Refusing("bad-pages", { pages: values.every });
        return make({ do: "split", every });
      },
    );
    return made ?? cancelled;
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

const arrange = command(
  ArrangePages,
  answering(ArrangePages, async (ctx, { file, name, folder, choose, ...how }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const into = await folderFor(ctx, pdf, folder);
    const own = await ctx.t("arranged", "{name}, arranged", { name: pdf.short });
    const make = (given: Omit<Extract<Task, { do: "arrange" }>, "do">, stem: string) => {
      const asked = Object.fromEntries(Object.entries(given).filter(([, v]) => v));
      if (!asked.pages && !asked.remove && !asked.turn) throw new Refusing("nothing-asked");
      return makeOne(ctx, [pdf], { do: "arrange", ...asked }, into, stem || own);
    };
    if (!choose) return make(how, stemOf(name) ?? "");
    const { count, message } = await pagesOf(ctx, pdf);
    const made = await asking(
      ctx,
      ArrangePages,
      {
        title: await ctx.t("arrange.title", "Arrange Pages"),
        message,
        ok: await ctx.t("arrange.ok", "Make a New PDF"),
        inputs: [
          {
            name: "pages",
            label: await ctx.t("arrange.pages", "Pages, in their new order"),
            value: how.pages ?? (count === 1 ? "1" : `1-${count}`),
            help: await ctx.t(
              "arrange.help",
              "For example 3, 1-2, 8-. Written 9-1, they go backwards.",
            ),
          },
          {
            name: "remove",
            label: await ctx.t("arrange.remove", "Pages to leave out"),
            value: how.remove ?? "",
          },
          {
            name: "turn",
            label: await ctx.t("arrange.turn", "Turn"),
            type: "select",
            value: String(how.turn ?? 0),
            options: [
              { value: "0", label: await ctx.t("arrange.none", "Not at all") },
              { value: "90", label: await ctx.t("arrange.right", "To the right") },
              { value: "270", label: await ctx.t("arrange.left", "To the left") },
              { value: "180", label: await ctx.t("arrange.half", "Upside down") },
            ],
          },
          {
            name: "turned",
            label: await ctx.t("arrange.turned", "Pages to turn"),
            value: how.turned ?? "",
            placeholder: await ctx.t("arrange.all", "All"),
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      async ({ pages, remove, turn, turned, name }) =>
        make(
          {
            ...(pages ? { pages } : {}),
            ...(remove ? { remove } : {}),
            ...(turned ? { turned } : {}),
            turn: Number(turn),
          },
          stemOf(name) ?? "",
        ),
    );
    return made ?? cancelled;
  }),
);

export const commands = () => [merge, split, arrange];
