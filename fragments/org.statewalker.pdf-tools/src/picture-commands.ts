// The commands on pictures: those of a PDF made smaller, pictures made a PDF, pages drawn as
// pictures.

import { command, nameOf, shownPath } from "@statewalker/core.sdk";
import { CompressPdf, PagesToPictures, PicturesToPdf } from "./api.js";
import { folderFor, type Pdf, pdfsAt, Refusing } from "./files.js";
import { type Level, PAPERS, type Paper, PICTURES, type Picture } from "./job.js";
import {
  answering,
  asking,
  cancelled,
  labelsOf,
  listed,
  makeFile,
  makeFolder,
  makeOne,
  pagesOf,
  selected,
  stemOf,
} from "./making.js";

const compress = command(
  CompressPdf,
  answering(CompressPdf, async (ctx, { file, level = "medium", name, folder, choose }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const into = await folderFor(ctx, pdf, folder);
    const own = await ctx.t("compressed", "{name}, compressed", { name: pdf.short });
    const make = async (level: Level, stem: string) => {
      const { uri, pages, size } = await makeFile(
        ctx,
        [pdf],
        { do: "compress", level },
        into,
        stem || own,
        ({ uri, size }) =>
          ctx.t("compress.made", "{name} is {percent}% smaller", {
            name: nameOf(uri),
            percent: Math.round(100 * (1 - size / pdf.size)),
          }),
      );
      return { uri, pages, before: pdf.size, after: size };
    };
    if (!choose) return make(level, stemOf(name) ?? "");
    const made = await asking(
      ctx,
      CompressPdf,
      {
        title: await ctx.t("compress.title", "Compress a PDF"),
        message: pdf.name,
        ok: await ctx.t("compress.ok", "Compress"),
        inputs: [
          {
            name: "level",
            label: await ctx.t("compress.level", "Quality of the pictures"),
            type: "select",
            value: level,
            options: [
              { value: "small", label: await ctx.t("compress.small", "Smallest file, for email") },
              { value: "medium", label: await ctx.t("compress.medium", "Good on a screen") },
              { value: "high", label: await ctx.t("compress.high", "Good in print") },
            ],
            help: await ctx.t("compress.help", "The text stays as it is, and can be searched."),
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      ({ level, name }) => make(level as Level, stemOf(name) ?? ""),
    );
    return made ?? cancelled;
  }),
);

const PICTURE = /\.(png|jpe?g)$/i;

const bind = command(
  PicturesToPdf,
  answering(PicturesToPdf, async (ctx, { files, paper = "a4", name, folder, choose }) => {
    const pictures = await pdfsAt(ctx, files ?? (await selected(ctx, PICTURE, "no-pictures")));
    const first = pictures[0] as Pdf;
    const into = await folderFor(ctx, first, folder);
    const make = (its: Pdf[], paper: Paper, stem: string) =>
      makeOne(ctx, its, { do: "bind", paper }, into, stem || first.short);
    if (!choose) return make(pictures, paper, stemOf(name) ?? "");
    const labels = labelsOf(pictures);
    const made = await asking(
      ctx,
      PicturesToPdf,
      {
        title: await ctx.t("bind.title", "Pictures to PDF"),
        message: await ctx.t("into", "The new file goes to {folder}", { folder: shownPath(into) }),
        ok: await ctx.t("arrange.ok", "Make a New PDF"),
        inputs: [
          {
            name: "files",
            label: await ctx.t("bind.files", "Pictures, one a line"),
            type: "multiline",
            value: labels.join("\n"),
            required: true,
            help: await ctx.t("bind.help", "Each gets a page, from the first line to the last."),
          },
          {
            name: "paper",
            label: await ctx.t("bind.paper", "Size of the pages"),
            type: "select",
            value: paper,
            options: [
              { value: "a4", label: await ctx.t("bind.a4", "A4") },
              { value: "letter", label: await ctx.t("bind.letter", "Letter") },
              { value: "picture", label: await ctx.t("bind.picture", "As large as the picture") },
            ],
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || first.short },
        ],
      },
      async (values) => {
        const its = listed(values.files, labels, pictures);
        if (!its.length) throw new Refusing("no-pictures");
        return make(
          its,
          PAPERS.find((p) => p === values.paper) ?? paper,
          stemOf(values.name) ?? "",
        );
      },
    );
    return made ?? cancelled;
  }),
);

const DOTS = [72, 150, 300];

const draw = command(
  PagesToPictures,
  answering(
    PagesToPictures,
    async (ctx, { file, pages, format = "png", dots = 150, folder, choose }) => {
      const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
      const parent = await folderFor(ctx, pdf, folder);
      const stem = await ctx.t("drawn", "{name}, pictures", { name: pdf.short });
      const page = await ctx.t("split.page", "{name}, page {pages}", { name: pdf.short });
      const make = async (pages: string | undefined, format: Picture, dots: number) => {
        const task = { do: "draw" as const, format, dots, ...(pages ? { pages } : {}) };
        const extension = format === "png" ? ".png" : ".jpg";
        const made = await makeFolder(ctx, pdf, task, {
          parent,
          stem,
          name: [page, page],
          extension,
        });
        return { folder: made.folder, files: made.files.map(({ uri }) => uri) };
      };
      if (!choose) return make(pages, format, dots);
      const { count, message } = await pagesOf(ctx, pdf);
      const made = await asking(
        ctx,
        PagesToPictures,
        {
          title: await ctx.t("draw.title", "Pages to Pictures"),
          message,
          ok: await ctx.t("draw.ok", "Make Pictures"),
          inputs: [
            {
              name: "pages",
              label: await ctx.t("draw.pages", "Pages"),
              value: pages ?? (count === 1 ? "1" : `1-${count}`),
              placeholder: "1-3, 7, 10-",
            },
            {
              name: "format",
              label: await ctx.t("draw.format", "Kind"),
              type: "select",
              value: format,
              options: [
                { value: "png", label: await ctx.t("draw.png", "PNG, for text and drawings") },
                { value: "jpeg", label: await ctx.t("draw.jpeg", "JPEG, for photos") },
              ],
            },
            {
              name: "dots",
              label: await ctx.t("draw.dots", "Dots per inch"),
              type: "select",
              value: String(dots),
              options: [...new Set([...DOTS, dots])]
                .sort((a, b) => a - b)
                .map((n) => ({ value: String(n), label: String(n) })),
            },
          ],
        },
        (values) =>
          make(
            values.pages,
            PICTURES.find((p) => p === values.format) ?? format,
            Number(values.dots) || dots,
          ),
      );
      return made ?? cancelled;
    },
  ),
);

export const pictureCommands = () => [compress, bind, draw];
