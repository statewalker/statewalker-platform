// The document-tools fragment's public contract: documents saved in another format, and joined into
// one. Each command makes new files, and leaves the ones it was given as they are. A PDF made from
// Markdown is system.files' `new-document`, for which the fragment gives the `DocumentEditor`.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.document-tools";
const { command } = declare(ID);

const optional = <S extends Parameters<typeof s.describe>[0]>(schema: S, description: string) =>
  s.optional(s.describe(schema, description));
const error = (data: Parameters<typeof s.object>[0], description: string) =>
  s.object(data, { description });

const Format = s.enum(["pdf", "docx", "pptx", "md"]);
const Folder = optional(
  s.string(),
  "The folder the result goes to, its resource URI; that of the first document when absent",
);
const Paper = optional(s.enum(["a4", "letter"]), "The paper of a PDF's pages: a4 when absent");
const Contents = optional(s.boolean(), "Begins a PDF with a table of contents");
const Choose = optional(
  s.boolean(),
  "true: the person chooses in a dialog first. Leave it out when you know what is wanted",
);

const Uri = s.string({ description: "The new file" });
const Cancelled = s.optional(s.boolean({ description: "The person gave up: nothing was made" }));
const Without = s.optional(
  s.array(s.string(), {
    description: "What could not be written there: a picture not found, letters the font lacks",
  }),
);

/** Why nothing is made. */
const notMade = {
  "bad-uri": error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}"),
  "storage-unavailable": error(
    { storage: s.string() },
    "This storage is kept by a browser ({storage}): open the app there",
  ),
  "no-selection": error({}, "Select documents first"),
  "not-found": error({ uri: s.string() }, "No file {uri}"),
  "not-a-folder": error({ uri: s.string() }, "{uri} is not a folder"),
  "not-readable": error(
    { file: s.string() },
    "{file} can't be read: it is damaged, has a password, or holds no text",
  ),
  "no-format": error(
    { format: s.string() },
    "This application makes no files of the type {format}",
  ),
  "too-large": error({ file: s.string() }, "{file} is too large to be made here"),
  busy: error({}, "Other documents are being made: try again in a minute"),
  "not-on-this-host": error({}, "PDFs can't be made where this application runs"),
  unavailable: error({ title: s.string() }, 'unavailable: no page to ask "{title}"'),
};

const SHARED = { categories: ["Files"], expose: ["agent", "mcp"] } as const;
const WORDS = ["document", "pdf", "word", "docx", "powerpoint", "pptx", "markdown"];

export const ConvertDocuments = command("convert", {
  ...SHARED,
  title: "Save in Another Format…",
  description:
    "Writes documents (Markdown, Word, PowerPoint, Excel, OpenDocument, PDF, web pages, e-books) as new PDF, Word, PowerPoint or Markdown files. Their words, headings, lists, tables and web links are kept, charts as their tables; their layout is not, and pictures only those that Markdown names. Several documents go to a new folder.",
  tags: ["files.write.content"],
  keywords: ["convert", "export", "save as", "print", ...WORDS],
  input: s.strict({
    files: optional(
      s.array(s.string(), { minItems: 1, maxItems: 100 }),
      "The documents' resource URIs; those selected when absent",
    ),
    format: optional(Format, "pdf when absent"),
    paper: Paper,
    contents: Contents,
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({
    files: s.optional(s.array(s.object({ uri: Uri, without: Without }))),
    folder: s.optional(
      s.string({ description: "The new folder, when there were several documents" }),
    ),
    left: s.optional(
      s.array(s.object({ uri: s.string(), why: s.string() }), {
        description: "Documents that nothing was made of, and why",
      }),
    ),
    cancelled: Cancelled,
  }),
  errors: {
    ...notMade,
    "same-format": error({ file: s.string() }, "{file} is of this format already"),
  },
});

export const JoinDocuments = command("join", {
  ...SHARED,
  title: "Join Documents into One…",
  description:
    "Writes several documents, of any types that can be read, as one new PDF, Word, PowerPoint or Markdown file, in the order of the list. Each is a chapter: it begins with its title, or its file's name, on a new page. To put the pages of PDFs together as they are, merge them instead.",
  tags: ["files.write.content"],
  keywords: ["combine", "merge", "book", "chapters", "table of contents", ...WORDS],
  input: s.strict({
    files: optional(
      s.array(s.string(), { minItems: 1, maxItems: 100 }),
      "The documents' resource URIs, in their order; those selected when absent",
    ),
    format: optional(Format, "pdf when absent"),
    name: optional(
      s.string({ maxLength: 200 }),
      "The new file's name; made of the first one's when absent",
    ),
    paper: Paper,
    contents: Contents,
    folder: Folder,
    choose: Choose,
  }),
  output: s.object({ uri: s.optional(Uri), without: Without, cancelled: Cancelled }),
  errors: { ...notMade, "one-only": error({}, "Choose two documents or more") },
});
