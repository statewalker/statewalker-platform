// How the commands make their PDFs: one, or a folder of them, and the person who waits is told.

import { type Ctx, nameOf } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import { type Done, selectedOf, telling as tellingOf } from "./asking.js";
import { type Pdf, run, withFreeName } from "./files.js";
import type { Piece, Report, Task } from "./job.js";
import { removeEmpty } from "./lend.js";

export { answering, asking, cancelled, labelsOf, listed } from "./asking.js";

/** The files of a kind, PDFs when none is named, that the person chose in the explorer. */
export const selected = (ctx: Ctx, kind = /\.pdf$/i, none = "no-selection") =>
  selectedOf(ctx, kind, none);

const telling = async <T>(
  ctx: Ctx,
  work: () => Promise<T>,
  done: (made: T) => Promise<Done>,
) =>
  tellingOf(
    ctx,
    { key: `${ID}/working`, text: await ctx.t("working", "Working on the PDF…") },
    work,
    done,
  );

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
  signed?: boolean;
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
      await run(ctx, pdfs, task, ({ count, report, signed }, write, size) =>
        // found once the file is there: another may have taken a name while it was made
        withFreeName(ctx, folder, stem, ".pdf", async (uri) => {
          await write(uri);
          made = {
            uri,
            pages: count,
            size,
            ...(report ? { report } : {}),
            ...(signed ? { signed } : {}),
          };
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
