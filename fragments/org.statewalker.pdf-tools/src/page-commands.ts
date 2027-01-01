// The commands on the pages of PDFs: joined, divided, arranged.

import { command, fail, shownPath } from "@statewalker/core.sdk";
import { ArrangePages, MergePdfs, SplitPdf } from "./api.js";
import { folderFor, type Pdf, pdfsAt, Refusing } from "./files.js";
import type { Task } from "./job.js";
import {
  answering,
  asking,
  cancelled,
  labelsOf,
  listed,
  makeFolder,
  makeOne,
  pagesOf,
  selected,
  stemOf,
} from "./making.js";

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
        const its = listed(values.files, labels, pdfs);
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
      makeFolder(ctx, pdf, task, { parent, stem, name: [page, pages], extension: ".pdf" });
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

export const pageCommands = () => [merge, split, arrange];
