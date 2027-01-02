// The fragment's commands: what each makes, and the dialog that asks for what it has to know.

import { type ArgsOf, type Ctx, command, nameOf, shownPath } from "@statewalker/core.sdk";
import {
  answering,
  asking,
  type Chosen,
  cancelled,
  filesAt,
  folderFor,
  labelsOf,
  listed,
  Refusing,
  removeEmpty,
  selectedOf,
  telling,
  withFreeName,
} from "@statewalker/fragment.pdf-tools/tools";
import { type DocumentLook, FileContent } from "@statewalker/system.files/api";
import type { DialogInput } from "@statewalker/system.workbench/api";
import { ConvertDocuments, ID, JoinDocuments } from "./api.js";
import { PAPERS, type Paper } from "./job.js";
import { LIMITS } from "./limits.js";
import {
  canMake,
  DOCUMENTS,
  FORMATS,
  type Format,
  formatOf,
  type MadeDocument,
  makeDocument,
} from "./making.js";
import { textOf } from "./reading.js";

/** The documents of a call, and the folder what is made of them goes to. */
async function documentsOf(ctx: Ctx, uris: readonly string[] | undefined, folder?: string) {
  const files = await filesAt(ctx, uris ?? (await selectedOf(ctx, DOCUMENTS)), DOCUMENTS);
  const first = files[0];
  if (!first) throw new Refusing("no-selection");
  return { files, first, into: await folderFor(ctx, first, folder) };
}

const working = async (ctx: Ctx) => ({
  key: `${ID}/working`,
  text: await ctx.t("working", "Writing the documents…"),
});

/** What is said of files made, with what is not in them. */
async function saying(ctx: Ctx, said: string, made: readonly MadeDocument[]) {
  const without = [...new Set(made.flatMap((its) => its.without ?? []))];
  if (!without.length) return said;
  const shown = without.slice(0, 3).join("; ") + (without.length > 3 ? "; …" : "");
  return `${said}. ${await ctx.t("made.without", "Left out: {what}", { what: shown })}`;
}

/** The fields both dialogs have: the format, and what a PDF is to look like. */
async function looks(
  ctx: Ctx,
  folder: string,
  {
    format,
    paper = "a4",
    contents,
  }: { format: Format; paper?: Paper | undefined; contents: boolean },
  not?: string,
): Promise<DialogInput[]> {
  const labels: Record<Format, string> = {
    pdf: await ctx.t("format.pdf", "PDF"),
    docx: await ctx.t("format.docx", "Word document"),
    pptx: await ctx.t("format.pptx", "PowerPoint presentation"),
    md: await ctx.t("format.md", "Markdown"),
  };
  const papers: Record<Paper, string> = {
    a4: await ctx.t("paper.a4", "A4"),
    letter: await ctx.t("paper.letter", "US Letter"),
  };
  const offered = FORMATS.filter((f) => f !== not && canMake(ctx.workspace, folder, f));
  return [
    {
      name: "format",
      label: await ctx.t("format", "Format"),
      type: "select",
      value: offered.includes(format) ? format : (offered[0] as Format),
      options: offered.map((value) => ({ value, label: labels[value] })),
    },
    ...(offered.includes("pdf")
      ? ([
          {
            name: "paper",
            label: await ctx.t("paper", "Paper of a PDF"),
            type: "select",
            value: paper,
            options: PAPERS.map((value) => ({ value, label: papers[value] })),
          },
          {
            name: "contents",
            label: await ctx.t("with-contents", "Table of contents (PDF)"),
            type: "checkbox",
            value: contents,
          },
        ] satisfies DialogInput[])
      : []),
  ];
}
const chosen = (values: Record<string, string>) => {
  const format = (values.format ?? "pdf") as Format;
  const look: DocumentLook =
    format === "pdf"
      ? { paper: (values.paper || "a4") as Paper, contents: values.contents === "true" }
      : {};
  return { format, look };
};
/** What a PDF is asked to look like; other types take nothing of it. */
const lookOf = (format: Format, { paper, contents }: DocumentLook): DocumentLook =>
  format === "pdf" ? { ...(paper && { paper }), ...(contents && { contents }) } : {};

const KEPT =
  "Words, headings, lists, tables, and links to the web are kept; a chart becomes its table. The layout is not kept, nor are links to files here, and pictures only when Markdown names them.";

/** Why nothing is made of one document, while others can be. */
const ITS_OWN = new Set(["not-readable", "too-large", "same-format"]);

/** One new file for each document: beside it, or in a new folder when there are several. */
async function convertEach(
  ctx: Ctx,
  files: readonly Chosen[],
  into: string,
  format: Format,
  look: DocumentLook,
): Promise<{
  files: MadeDocument[];
  folder?: string;
  left?: { uri: string; why: string }[];
}> {
  const make = async (file: Chosen, folder: string) => {
    if (formatOf(file) === format) throw new Refusing("same-format", { file: file.name });
    const markdown = await textOf(ctx, file, folder, { views: format === "md" });
    return makeDocument(ctx, { folder, stem: file.stem, format, markdown }, look);
  };
  const [first] = files;
  if (files.length === 1 && first) return { files: [await make(first, into)] };

  const made: MadeDocument[] = [];
  const left: { uri: string; why: string }[] = [];
  let why: unknown;
  let folder = "";
  const stem = await ctx.t("convert.folder", "Documents, converted");
  const within = async (file: Chosen) => {
    if (folder) return make(file, folder);
    return withFreeName(ctx, into, stem, "", async (its) => {
      // its name is taken once something is in it
      const one = await make(file, its);
      folder = its;
      return one;
    });
  };
  try {
    for (const file of files)
      try {
        made.push(await within(file));
      } catch (e) {
        if (!(e instanceof Refusing && ITS_OWN.has(e.code))) throw e;
        why ??= e;
        left.push({ uri: file.uri, why: e.code });
      }
    if (!made.length) throw why;
  } catch (e) {
    for (const { uri } of made)
      await ctx.workspace
        .resource(uri)
        .require(FileContent)
        .remove()
        .catch(() => false);
    if (folder) await removeEmpty(ctx, folder);
    throw e;
  }
  return { files: made, folder, ...(left.length ? { left } : {}) };
}

const convert = command(
  ConvertDocuments,
  answering(ConvertDocuments, async (ctx, input: ArgsOf<typeof ConvertDocuments>) => {
    const { format = "pdf", paper, contents = false, choose } = input;
    const { files, first, into } = await documentsOf(ctx, input.files, input.folder);
    const make = async (format: Format, look: DocumentLook) =>
      telling(
        ctx,
        await working(ctx),
        () => convertEach(ctx, files, into, format, look),
        async ({ files: made, folder, left }) => {
          const [one] = made as [MadeDocument];
          const said = folder
            ? await ctx.t("made.several", "Documents made: {count}, in {folder}", {
                count: made.length,
                folder: nameOf(folder),
              })
            : await ctx.t("made", "{name} is made", { name: nameOf(one.uri) });
          const not = left
            ? `. ${await ctx.t("made.left", "Nothing was made of: {files}", {
                files: left.map(({ uri }) => nameOf(uri)).join(", "),
              })}`
            : "";
          return { text: await saying(ctx, said + not, made), open: folder ?? one.uri };
        },
      );
    if (!choose) return make(format, lookOf(format, { paper, contents }));
    const several = files.length > 1;
    const about = several
      ? await ctx.t("about", "Documents: {count}. The new ones go to a new folder in {folder}", {
          count: files.length,
          folder: shownPath(into),
        })
      : first.name;
    const made = await asking(
      ctx,
      ConvertDocuments,
      {
        title: await ctx.t("convert.title", "Save in Another Format"),
        message: `${about}\n\n${await ctx.t("kept", KEPT)}`,
        ok: await ctx.t("convert.ok", "Save"),
        inputs: await looks(
          ctx,
          into,
          { format, paper, contents },
          several ? undefined : formatOf(first),
        ),
      },
      async (values) => {
        const { format, look } = chosen(values);
        return make(format, look);
      },
    );
    return made ?? cancelled;
  }),
);

const join = command(
  JoinDocuments,
  answering(JoinDocuments, async (ctx, input: ArgsOf<typeof JoinDocuments>) => {
    const { format = "pdf", paper, contents = false, choose } = input;
    const { files, first, into } = await documentsOf(ctx, input.files, input.folder);
    const own = await ctx.t("join.name", "{name}, joined", { name: first.short });
    const stemOf = (name: string | undefined) =>
      name
        ?.trim()
        .replace(/\.(pdf|docx|pptx|md)$/i, "")
        .trim() || own;
    const make = async (
      files: readonly Chosen[],
      stem: string,
      format: Format,
      look: DocumentLook,
    ) => {
      if (files.length < 2) throw new Refusing("one-only");
      return telling(
        ctx,
        await working(ctx),
        async () => {
          const texts: string[] = [];
          let letters = 0;
          for (const file of files) {
            const text = await textOf(ctx, file, into, { chapter: true, views: format === "md" });
            letters += text.length;
            if (letters > LIMITS.letters)
              throw new Refusing("too-large", { file: `${stem}.${format}` });
            texts.push(text);
          }
          const markdown = texts.join("\n\n");
          return makeDocument(
            ctx,
            { folder: into, stem, format, markdown },
            { ...look, chapters: true },
          );
        },
        async (made) => ({
          text: await saying(
            ctx,
            await ctx.t("made", "{name} is made", { name: nameOf(made.uri) }),
            [made],
          ),
          open: made.uri,
        }),
      );
    };
    if (!choose)
      return make(files, stemOf(input.name), format, lookOf(format, { paper, contents }));
    const labels = labelsOf(files);
    const made = await asking(
      ctx,
      JoinDocuments,
      {
        title: await ctx.t("join.title", "Join Documents into One"),
        message: await ctx.t("kept", KEPT),
        ok: await ctx.t("join.ok", "Join"),
        inputs: [
          {
            name: "files",
            label: await ctx.t("join.files", "Documents, in their order"),
            type: "multiline",
            value: labels.join("\n"),
            help: await ctx.t("join.help", "One a line. Move the lines to change the order."),
          },
          {
            name: "name",
            label: await ctx.t("join.new", "Name of the new document"),
            value: stemOf(input.name),
          },
          ...(await looks(ctx, into, { format, paper, contents: input.contents ?? true })),
        ],
      },
      async (values) => {
        const { format, look } = chosen(values);
        return make(listed(values.files, labels, files), stemOf(values.name), format, look);
      },
    );
    return made ?? cancelled;
  }),
);

export const commands = () => [convert, join];
