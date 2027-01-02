// The files fragment's public contract: what other fragments (and the page) may import from it.
// Types and tokens only; no implementation (test/architecture.test.ts holds every fragment to it).
// Its commands are declared in the fragment declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#1009): each token says its title, its input, its output and the
// errors a caller can act on, in core.sdk's schema builders (`s.*`, plain JSON Schema as they
// are; statewalker/statewalker-root#1020), every key `<id>/<local>` built by `declare(ID)`. An error's description
// is its English message, `{field}` filled from its data; other languages say it as
// `error.<code>` (the `./l10n` sidecar). One code means one message across every command.

import type { CommandToken, FilesSpec, ProjectData, ProjectManifest } from "@statewalker/core.sdk";
import { type Rendition, viewToken } from "@statewalker/core.sdk";
import { declare, type Infer, type Schema, type SchemaLike, s } from "@statewalker/core.sdk/schema";
import { AGENT_ASKED } from "@statewalker/system.workbench/api";
import type { FileInfo, FilesApi } from "@statewalker/webrun-files";
import type { FileMovesApi } from "./moves.js";

export type { FilesSpec };

export const ID = "system.files";
const { command, adapter, change, key } = declare(ID);

/** The page component of a text editor (client.ts, on CodeMirror): `text` is bound to the view
 * object's draft field, `uri` names the file (its language). Mod-S runs the object's `save`. */
export const CODE_EDITOR = "CodeEditor";
/** A button that saves a file (`uri`) on the person's computer, its label `text`. */
export const DOWNLOAD_BUTTON = "FileDownload";
/** Instead of an editor: that nothing here shows the file, or that it is too long, and Download. */
export const NO_VIEWER = "system.files/no-viewer";
/** The setting that says which editor opens a Markdown file, by its id. */
export const MARKDOWN_EDITOR_SETTING = "system.files/markdown-editor";

/** The slot under a file in its editors: what fragments show there of the file (`filling()`), whose
 * address is the view's `params.uri`. */
export const BELOW_FILE = "file.below";

/** How a file that a project's build makes a page of (a notebook) is shown as that page, where
 * something shows them: the call whose view it is, which an editor shows beside the text. */
export interface BuiltPageApi {
  /** Undefined for a file that becomes no page. */
  callOf(uri: string): Promise<{ command: string; args: Record<string, unknown> } | undefined>;
}

export interface CodeEditorProps {
  text: string;
  uri: string;
  /** Another value once the file's base version may have moved. */
  base?: string;
}

/** An entry of a folder whose storage may take long to tell a file's size and date. */
export type NamedFile = Pick<FileInfo, "kind" | "name" | "path"> & {
  size?: number;
  lastModified?: number;
};

/** A project's storage, as a real FilesApi (each call travels to the files fragment's instance). */
export interface ProjectFiles {
  readonly files: FilesApi;
  readonly spec: FilesSpec;
  /** What is in the folder `path`, as `files.list`, but soon: where the storage takes long to tell
   * the files' sizes and dates, they are left out. */
  entries?(path: string): AsyncIterable<NamedFile>;
  /** Nobody can write in it (`StorageType.readOnly`). An editor's view says so in its datum `locked`:
   * the page then lets nobody type, and tells why. */
  readonly readOnly: boolean;
  /** A folder of the person's computer, where the browser lets nobody write in a `.git`: those made
   * here are kept in the workspace, and found in their folders all the same. */
  readonly keepsGit?: boolean;
  /** The project's files as resource URIs (the first 500; dot paths skipped). */
  list(): Promise<string[]>;
  /** The project's FilesApi as `caller` (a token, an agent's too) may reach it: a hidden path is
   * missing, a write where they may not write is refused (the runtime's 403); a folder's copy
   * takes only what they see, and a folder holding an entry they may not change is neither moved
   * nor removed (statewalker/statewalker-root#940). Its changes are told at once, as the caller's:
   * who writes through it does not tell them again (`resource.changed()`), which would forget whose
   * they are. */
  as(caller: string): FilesApi;
}

/** One resource's content, read and written through its project's FilesApi. */
export interface FileContent {
  readonly files: FilesApi;
  /** The resource's path in `files` ("/docs/a.md"). */
  readonly path: string;
  text(): Promise<string | undefined>;
  bytes(): Promise<Uint8Array | undefined>;
  /** Writes, then marks the resource changed: every view derived from it recomputes. */
  write(content: string | Uint8Array): Promise<void>;
  remove(): Promise<boolean>;
  exists(): Promise<boolean>;
}

// ---- a file's content as a document, whatever its type --------------------------------------

/** Where a section is in its file: what a citation opens. */
export interface SectionPlace {
  /** In a text: its first and last line, from 1. */
  startLine?: number;
  endLine?: number;
  /** In a PDF: its page, from 1. */
  page?: number;
  /** In a workbook: its sheet, and its first and last row, from 1. */
  sheet?: string;
  startRow?: number;
  endRow?: number;
  /** In a presentation: its slide, from 1. */
  slide?: number;
  /** In a recording or a video: when it begins, in seconds from the start. */
  time?: number;
}

/** A piece of a document: a heading with what follows it up to the next heading, a page, a part of
 * a sheet, a slide, a minute of a recording, a function or another symbol of a file of code. */
export interface DocumentSection {
  /** Its name in the document, the same as long as its title is ("budget", "budget-2"); "" for what
   * comes before the first heading. A symbol's is its name. */
  key: string;
  title: string;
  /** The heading's level, 1 to 6; 0 for a section with none. */
  level: number;
  place: SectionPlace;
  /** Its Markdown is one block of code, or data, and the section has no heading. */
  code?: boolean;
}

/** A Portable Text block: text (`_type: "block"`), or a `table`, `code`, `image`, `html`,
 * `callout`, `horizontal-rule`, as `@portabletext/markdown` makes them. Its keys are the same each time the
 * same content is read. */
export interface ContentBlock {
  _type: string;
  _key: string;
  [field: string]: unknown;
}

/** A file's content as an object. Its sections follow one another and hold all of it. */
export interface ContentDocument {
  readonly sections: readonly DocumentSection[];
  /** The Portable Text blocks of a section, or of the whole document. */
  blocks(section?: string): ContentBlock[];
  /** A section, or the whole document, as Markdown. */
  markdown(section?: string): string;
}

/** Reads a file as a document. A fragment provides it at the resource level for the MIME types or
 * extensions it knows (`provide(MarkdownAdapter, { level: "resource", mime, extensions, create })`);
 * the provider of the highest priority reads the file. It only reads: a document's Markdown is not
 * what the file holds, letter for letter. */
export interface MarkdownAdapter {
  /** Undefined when there is no file; throws `Unreadable` (`./content`) for one it can't read. */
  document(): Promise<ContentDocument | undefined>;
}

/** What one change of an `EditDocument` did, to show it before and after. */
export interface ChangedPlace {
  /** Which change, from 1. */
  edit: number;
  /** Where in the document: its section, a cell. */
  where: string;
  /** What was there and what is there now: text, or Markdown for what was added. */
  before?: string;
  after?: string;
  /** What went with it that the text does not show: "1 picture, 1 comment". */
  lost?: string;
}
export interface EditedDocument {
  bytes: Uint8Array;
  places: ChangedPlace[];
  /** What could not be written as asked: a picture that is not there. */
  left: string[];
  /** How many formulas depend on what changed: the file no longer says their results, and the
   * program that opens it works them out again. */
  stale?: number;
}
/** The bytes of a picture, by the address a Markdown text gives it; undefined for none. */
export type Pictures = (src: string) => Promise<Uint8Array | undefined>;

/** Runs a command as whoever asked for what it is needed for. */
export type RunsCommand = <I extends object, O>(command: CommandToken<I, O>, args: I) => Promise<O>;

/** How a document that is made is to look, where its type can. */
export interface DocumentLook {
  /** The paper of its pages: A4 when absent. */
  paper?: "a4" | "letter";
  /** Begins with a table of contents. */
  contents?: boolean;
  /** Each heading of the first level begins a new page. */
  chapters?: boolean;
}

/** Changes and makes files that are no text, beside the `MarkdownAdapter` that reads them. A
 * fragment provides it at the resource level for the extensions it knows. It works on bytes and
 * writes nothing: `EditDocument` and `NewDocument` do. */
export interface DocumentEditor {
  /** `bytes` with `edits` made, in their order, all of them or none; all they do not name stays.
   * Throws `NotEdited` or `Unreadable` (`./content`). Absent for a type that is only made. */
  edit?: (
    bytes: Uint8Array,
    edits: readonly DocumentEdit[],
    picture: Pictures,
  ) => Promise<EditedDocument>;
  /** A new file that says what `markdown` does; absent for a type that is not made. */
  make?: (
    markdown: string,
    picture: Pictures,
    look?: DocumentLook,
  ) => Promise<{ bytes: Uint8Array; left: string[] }>;
  /** Keeps the file as it is now, before it is changed; `run` runs a command as whoever asks.
   * `none`: nothing here keeps versions of it. Throws when it should be kept and cannot. */
  keep?(run: RunsCommand): Promise<"kept" | "none">;
}

// ---- kinds of storage (statewalker/statewalker-root#1135) --------------------------------------

/** One field of a storage's form. Its texts are English; the contributing fragment's messages say
 * them in other languages, under `storages.<type id>.<name>.label`, `.placeholder`, `.help` and
 * `.options.<value>`. */
export interface StorageParameter {
  name: string;
  label: string;
  /** text by default. A password is put in the person's vault before anything is stored, and
   * never shown again; a folder is picked on the person's computer (a `page-local` handle). */
  type?: "text" | "password" | "checkbox" | "select" | "folder";
  required?: boolean;
  placeholder?: string;
  help?: string;
  default?: string | boolean;
  /** A select's choices. */
  options?: { value: string; label: string }[];
  /** Says which store or account it is: changing it asks for the passwords again, so that a stored
   * one is never sent to another place. */
  identity?: boolean;
}

/** A form's values, by parameter name. */
export type StorageValues = Record<string, string | boolean>;

/** What a kind of storage says texts with: its fragment's, in the interface language (`Ctx.t`). */
export interface StorageTexts {
  t(key: string, english: string, params?: Record<string, unknown>): Promise<string>;
}

/** A kind of storage a person can mount in any folder: what its form asks, and the storage spec
 * the answers make. A fragment contributes one with `provide(StorageTypes, { level: "workspace",
 * create: () => type })`; it is offered where the host has its `backend`. Its title and help are
 * translated under `storages.<id>.title` and `storages.<id>.help`. */
export interface StorageType {
  /** Lower-case letters, digits and "-", short: it starts the names of its mounts. */
  id: string;
  title: string;
  icon: string;
  help?: string;
  /** Its place among the others. */
  order?: number;
  /** The files backend that opens its specs. One a page holds starts with "page-". */
  backend: string;
  parameters: readonly StorageParameter[];
  /** false: its mounts are known, but no new one is offered. */
  offered?: boolean;
  /** Nobody can write in its mounts (a version in a repository): the editors show their files only to
   * read, and say so. */
  readOnly?: boolean;
  /** The files of the mount named `mount`, of this kind, where the fragment serves them itself, from what the
   * runtime has already (a version in a repository, several folders compared): no backend of the
   * host opens its specs then, and `backend` only names them. Asked once per mount, for every
   * caller: their path rules hold around it. Nothing watches such a storage: whoever serves it
   * tells its changes (`workspace.changed`). */
  open?(mount: string): FilesApi;
  /** What is wrong with the values as typed, before anything is stored. */
  validate?(
    values: StorageValues,
    ctx: StorageTexts,
  ): StorageProblem | undefined | Promise<StorageProblem | undefined>;
  /** The spec of a mount named `name` (its spec so far, when one is changed). A password's value
   * is its `vault:` reference, to keep in the spec as it is. */
  toSpec(values: StorageValues, mount: { name: string; spec?: FilesSpec }): FilesSpec;
  /** The values `spec` was made from; a password's is the reference in it. */
  fromSpec(spec: FilesSpec): StorageValues;
  /** Where its files are, in a few words, beside the mount's name. Never a secret. */
  describe(spec: FilesSpec): string;
  /** `error` as whoever set it up reads it: what to change. */
  explain?(ctx: StorageTexts, spec: FilesSpec, error: string): Promise<string>;
}
/** What is wrong with a parameter's value. */
export interface StorageProblem {
  name: string;
  message: string;
}
export const StorageTypes = adapter<StorageType>("storage-type");

export const ProjectFiles = adapter<ProjectFiles>("project");
export const BuiltPage = adapter<BuiltPageApi>("built-page");
export const MarkdownAdapter = adapter<MarkdownAdapter>("markdown");
export const DocumentEditor = adapter<DocumentEditor>("document-editor");

/** resource+text://… : a text file's content as a string, typed by the file's MIME type. Views
 * and editors that work on text read it, not the bytes: a fragment that gives another kind of
 * file a text view makes it readable by all of them (statewalker-root#705). */
export const Text = viewToken<Rendition & { body: string }>("text");
/** resource+picture://… : a file drawn as a picture that any browser shows (`image/svg+xml`), for
 * where the page's own viewer is not: a site built of notes shows such a file where a picture's
 * address names it. Give it `extensions`: they say which files have one. */
export const Picture = viewToken<Rendition & { body: string }>("picture");
export const FileContent = adapter<FileContent>("content");

// ---- the schemas the tokens share -----------------------------------------------------------

const described = <S extends Schema>(schema: S, description: string) =>
  s.describe(schema, description);

/** A resource's URI, as a command's argument. */
const Uri = described(s.string(), "A resource URI: resource://<project>/<path>");
const Uris = described(s.array(s.string()), "Resource URIs: resource://<project>/<path>");
const Count = s.integer({ minimum: 0 });
const Shown = s.object({ surfaceId: s.string() });
const Cancelled = s.object({ cancelled: s.literal(true) });
/** What went into the folder; `failed`: the entries that did not, the others having gone. */
const Done = s.object({
  done: s.array(s.string()),
  failed: s.optional(s.array(s.object({ uri: s.string(), reason: s.string() }))),
});
const Clipboard = s.object({ clipboard: s.array(s.string()) });
const AtUri = s.object({ uri: s.string() });
const Names = s.object({ projects: s.array(s.string()) });
/** An optional argument, described. */
const optional = <S extends Schema>(schema: S, description: string) =>
  s.optional(described(schema, description));
/** The entry a command acts on; the selection's when absent. */
const Target = (what = "The file or folder; the selection's when absent") =>
  optional(s.string(), what);

/** An error's data and its English message. */
const error = <P extends Readonly<Record<string, SchemaLike>>>(entries: P, message: string) =>
  s.object(entries, { description: message });

// the errors, by code: each code one message wherever it is declared
const BadUri = error({ uri: s.string() }, "Not a resource URI of this workspace: {uri}");
const StorageUnavailable = error(
  { storage: s.string() },
  "This storage is kept by a browser ({storage}): open the app there",
);
/** A dialog with no page to show it (the workbench's "unavailable"): a caller with no page passes
 * the answer as an argument. */
const Unavailable = error({ title: s.string() }, 'unavailable: no page to ask "{title}"');
const NotFound = error({ uri: s.string() }, "No {uri}");
const NotAFile = error({ uri: s.string() }, "Not a file: {uri}");
const TooLarge = error(
  { name: s.string(), size: s.number(), max: s.number() },
  'The file "{name}" is {size} MB. One of more than {max} MB can\'t be downloaded here',
);
const NotAFolder = error({ uri: s.string() }, "{uri} is not a folder");
const NoSelection = error({}, "Select a file or folder first");
const NoProject = error({}, "No project to create in");
const NotAName = error({ name: s.string() }, 'Not a name: "{name}"');
const Exists = error({ uri: s.string() }, "{uri} exists");
const NotAView = error({ uri: s.string() }, "Not a view URI: {uri}");
const NoEditor = error({ uri: s.string(), mime: s.string() }, "No editor for {uri} ({mime})");
const NotItsEditor = error({ uri: s.string(), editor: s.string() }, "{editor} does not open {uri}");
const MoveRoot = error({ uri: s.string() }, "{uri} is a project's root");
const IntoItself = error({ name: s.string() }, "Cannot put {name} inside itself");
const CannotMove = error({ from: s.string(), to: s.string() }, "Cannot move {from} to {to}");
const CannotCopy = error({ from: s.string(), to: s.string() }, "Cannot copy {from} to {to}");
const NoMount = error({ name: s.string() }, 'No project "{name}"');
const NotAMountPoint = error(
  { mountPoint: s.string() },
  'Not a mount point: "{mountPoint}" (segments like "notes" or "cloud/team"; the first in lower case, digits and "-")',
);
const MountedAlready = error({ name: s.string() }, '"{name}" is mounted');
const MountPointTaken = error(
  { mountPoint: s.string(), title: s.string() },
  '"{mountPoint}" is the mount point of {title}',
);

/** What any command that reaches a storage may fail with. */
const storage = { "bad-uri": BadUri, "storage-unavailable": StorageUnavailable } as const;
/** What a command that may ask its person fails with besides. */
const asking = { unavailable: Unavailable } as const;
/** What copying or moving entries may fail with (`transfer`). */
const transferring = {
  ...storage,
  ...asking,
  ...AGENT_ASKED,
  "not-found": NotFound,
  "not-a-folder": NotAFolder,
  "move-root": MoveRoot,
  "into-itself": IntoItself,
  "cannot-move": CannotMove,
  "cannot-copy": CannotCopy,
} as const;
/** What opening a file in an editor may fail with. */
const opening = {
  ...storage,
  ...asking,
  "no-selection": NoSelection,
  "not-found": NotFound,
  "not-a-view": NotAView,
  "no-editor": NoEditor,
  "not-its-editor": NotItsEditor,
} as const;

/** `token`, its result typed `R`: an SDK type its output schema describes loosely (`R` must
 * fit the schema's type). */
const resultOf =
  <R>() =>
  <A, O, E extends object>(token: CommandToken<A, O, E>) =>
    token as unknown as CommandToken<A, R extends O ? R : never, E>;

export const SaveFile = command("save", {
  title: "Save",
  categories: ["Files"],
  tags: ["files.write.content"],
  input: s.strict({ uri: Uri, text: described(s.string(), "The file's new text") }),
  output: described(s.string(), "What was saved, in words"),
  errors: storage,
});

// ---- the files commands (apps/files' `read`, `write`, `stat`, `list`, `mime-type`): a resource
// by URI, `resource://<project>/<path>`; a project's root is `resource://<project>`.

/** What is at a URI: a file, a folder, or nothing. */
export interface Entry {
  uri: string;
  name: string;
  kind: "file" | "directory";
  size?: number;
  mtime?: number;
  mimeType?: string;
}
const EntryFields = {
  uri: s.string(),
  name: s.string(),
  kind: s.enum(["file", "directory"]),
  size: s.optional(Count),
  mtime: s.optional(s.number()),
  mimeType: s.optional(s.string()),
};
const EntrySchema = s.object(EntryFields) satisfies Schema<Entry>;

export const ReadFile = command("read", {
  title: "Read a file",
  description:
    "Reads a file of a project as text, or its bytes. Use it for text files and code; read-document reads PDF, Word, Excel and other documents.",
  categories: ["Files"],
  tags: ["files.read.content"],
  keywords: ["open", "content", "text", "show", "cat"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Uri,
    encoding: optional(s.enum(["text", "base64"]), "text (the default), or the bytes as base64"),
  }),
  output: s.object({
    text: s.optional(s.string()),
    base64: s.optional(s.string()),
    mimeType: s.string(),
    size: Count,
    mtime: s.optional(s.number()),
  }),
  errors: { ...storage, "not-a-file": NotAFile },
});
const From1 = s.optional(s.integer({ minimum: 1 }));
/** Why a file can't be read as a document: `no-text`, a document whose pages hold no text (scanned,
 * or empty); `recognizing`, not yet, as the text of its pictures is being recognized, or its sound is being heard; `busy`, not now, as too many are being read;
 * `not-on-this-host`, as its host lacks what the reading needs. */
export const UNREADABLE = [
  "not-text",
  "no-text",
  "recognizing",
  "too-large",
  "damaged",
  "protected",
  "busy",
  "not-on-this-host",
] as const;
export type UnreadableReason = (typeof UNREADABLE)[number];

const Unreadable = error(
  { uri: s.string(), reason: s.enum([...UNREADABLE]) },
  "{uri} can't be read as text ({reason})",
);

const SectionPlaceSchema = s.object({
  startLine: From1,
  endLine: From1,
  page: From1,
  sheet: s.optional(s.string()),
  startRow: From1,
  endRow: From1,
  slide: From1,
  time: s.optional(s.number({ minimum: 0 })),
});

/** The longest text `read-document` answers with, in characters. */
export const MAX_ANSWER = 100_000;
/** The most sections `read-document` lists. */
export const MAX_SECTIONS = 1000;

/** Reads a file of any type a fragment knows as Markdown, whole or one section of it. */
export const ReadDocument = command("read-document", {
  title: "Read a document",
  description:
    "Reads a document of any known type (PDF, Word, Excel, PowerPoint, OpenDocument, e-books, Markdown) as Markdown, whole or one section of it.",
  categories: ["Files"],
  tags: ["files.read.content"],
  keywords: ["pdf", "word", "excel", "powerpoint", "epub", "open", "content", "convert"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Uri,
    section: optional(s.string(), "A section's key; the whole document when absent"),
  }),
  output: s.object({
    markdown: s.string(),
    truncated: described(
      s.boolean(),
      `Whether the text was cut at ${MAX_ANSWER} characters: read it section by section`,
    ),
    sections: described(
      s.array(
        s.object({
          key: s.string(),
          title: s.string(),
          level: Count,
          place: SectionPlaceSchema,
        }),
      ),
      `The document's sections, in order, with their places in the file; the first ${MAX_SECTIONS}`,
    ),
    sectionCount: described(Count, "How many sections the document has"),
  }),
  errors: {
    ...storage,
    "not-a-file": NotAFile,
    "no-section": error(
      { uri: s.string(), section: s.string() },
      'No section "{section}" in {uri}',
    ),
    unreadable: Unreadable,
  },
});

// ---- changing a document ----------------------------------------------------------------------

/** The most changes one `EditDocument` or `EditFile` makes. */
export const MAX_EDITS = 100;
const InSection = {
  section: optional(
    s.string(),
    "The key of the section it is in, from read-document; the whole document when absent",
  ),
};
const Loses = {
  lose: optional(
    s.boolean(),
    "Take out what is in it besides words too, once you were told what that is (would-lose)",
  ),
};
const NthTable = s.integer({ minimum: 1, description: "Which table of the section, from 1" });
const OnePlace =
  "Words of the paragraph, or of the table, beside which it goes; they are there once";
/** The most cells one change sets, rows it adds, and columns of a row. */
const MAX_CELLS = 1000;
const InSheet = {
  sheet: optional(s.string(), "The sheet's name; the first sheet when absent"),
};
const CellValue = s.union([s.string(), s.number(), s.boolean()], {
  description:
    'A number as a number, a date as "2026-05-01", a share as 0.15 or "15%", a formula as "=SUM(B2:B6)" (names of functions in English, commas between arguments), other text as it is; "\'=x" is the text "=x"; "" empties the cell',
});
const Rows = s.array(s.array(CellValue, { maxItems: 200 }), {
  minItems: 1,
  maxItems: MAX_CELLS,
  description: "The rows, each its cells in order",
});
const DocumentEditSchema = s.union([
  s.strict(
    {
      do: s.literal("replace"),
      ...InSection,
      old: s.string({
        minLength: 1,
        description:
          "The words to replace, as they are read, without Markdown signs, in one paragraph or cell, with enough around them to be there once",
      }),
      new: s.string({ description: "The words in their place; empty: they are removed" }),
      all: optional(s.boolean(), "Replace them everywhere they are"),
    },
    { description: "Replaces words, and keeps how they look" },
  ),
  s.strict(
    {
      do: s.literal("add"),
      ...InSection,
      after: optional(s.string({ minLength: 1 }), OnePlace),
      before: optional(s.string({ minLength: 1 }), OnePlace),
      markdown: s.string({
        minLength: 1,
        description:
          "What to add: paragraphs, headings, lists, tables, links, pictures. A list beside an item of a list goes on with that list",
      }),
    },
    {
      description:
        "Adds text, in the look of the document: at the end of the section when neither `after` nor `before` says where",
    },
  ),
  s.strict(
    {
      do: s.literal("remove"),
      ...InSection,
      paragraph: s.string({
        minLength: 1,
        description: "The whole text of the paragraph, heading or list item",
      }),
      ...Loses,
    },
    { description: "Takes a paragraph out" },
  ),
  s.strict(
    { do: s.literal("remove-table"), ...InSection, table: NthTable, ...Loses },
    { description: "Takes a table out" },
  ),
  s.strict(
    {
      do: s.literal("set-cell"),
      ...InSection,
      table: s.optional(NthTable),
      row: s.integer({
        minimum: 1,
        description: "The row as it is read, from 1, the header's too",
      }),
      column: s.integer({ minimum: 1, description: "The column, from 1" }),
      text: s.string({ description: "The cell's new text; each line is a paragraph" }),
      ...Loses,
    },
    { description: "Gives a cell of a table of a Word document another text" },
  ),
  s.strict(
    {
      do: s.literal("set-cells"),
      ...InSheet,
      cells: s.array(
        s.strict({
          cell: s.string({
            pattern: /^[A-Za-z]{1,3}[1-9]\d{0,6}$/,
            description: 'The cell\'s name: "B7"',
          }),
          value: CellValue,
        }),
        { minItems: 1, maxItems: MAX_CELLS },
      ),
    },
    {
      description:
        "Sets cells of an Excel workbook or a CSV file, by their names; each keeps its look. Read the names and the formulas first (org.statewalker.office/read-cells)",
    },
  ),
  s.strict(
    { do: s.literal("add-rows"), ...InSheet, rows: Rows },
    {
      description:
        "Adds rows under the last one of a sheet or a CSV file, from its first column, in the look of the row above",
    },
  ),
  s.strict(
    {
      do: s.literal("add-sheet"),
      sheet: s.string({ minLength: 1, maxLength: 31, description: "The new sheet's name" }),
      rows: s.optional(Rows),
    },
    { description: "Adds a sheet after the others of a workbook" },
  ),
]);
/** One change of a document. */
export type DocumentEdit = Infer<typeof DocumentEditSchema>;

const NotADocument = error(
  { uri: s.string() },
  "{uri} is of no type that can be changed or made this way. A text file is changed with `edit` and written with `write`",
);
const whichEdit = { uri: s.string(), edit: s.number() };
/** Why a document was left as it is (`NotEdited`, `./content`). */
const notEdited = {
  "not-there": error(
    whichEdit,
    "Nothing was changed: {uri} does not hold the text of edit {edit}. Read the file again: each space and line end counts",
  ),
  "several-there": error(
    { ...whichEdit, count: s.number() },
    "Nothing was changed: {uri} holds the text of edit {edit} {count} times. Give more of what is around it, or `all`",
  ),
  "edit-section": error(
    { ...whichEdit, section: s.string() },
    'Nothing was changed: {uri} has no section "{section}" for edit {edit}. Read the document again',
  ),
  "no-cell": error(
    whichEdit,
    "Nothing was changed: {uri} has no such table or cell for edit {edit}, or the cell is merged with another. Read the document again",
  ),
  "no-sheet": error(
    { ...whichEdit, sheet: s.string() },
    'Nothing was changed: {uri} has no sheet "{sheet}" for edit {edit}',
  ),
  "one-place": error(whichEdit, "Nothing was changed: edit {edit} has both `after` and `before`"),
  "would-lose": error(
    { ...whichEdit, what: s.string() },
    "Nothing was changed: edit {edit} would also take out of {uri}: {what}. Change the words around it, or say `lose` if it may go",
  ),
  "cannot-change": error(
    { ...whichEdit, what: s.string() },
    "Nothing was changed: edit {edit} is in a place of {uri} that can't be changed here: {what}",
  ),
} as const;
export type NotEditedCode = keyof typeof notEdited;
/** What only one that writes may fail with. */
const notWritten = {
  "no-version": error(
    { uri: s.string(), reason: s.string() },
    "Nothing was changed: a version of {uri} could not be kept first ({reason})",
  ),
  "changed-meanwhile": error(
    { uri: s.string() },
    "Nothing was changed: {uri} was changed by someone else meanwhile. Read it again",
  ),
} as const;
const Left = s.optional(
  s.array(s.string(), { description: "What could not be written: a picture not found" }),
);

/** Changes places of a document that is no text (Word, Excel, PowerPoint) or of a table (CSV), and leaves the rest of the file as it is:
 * by the `DocumentEditor` of its type. A version is kept first where the application keeps them. */
export const EditDocument = command("edit-document", {
  title: "Change a document",
  description:
    "Changes places of a document, and leaves the rest of the file as it is. Word: words, paragraphs, headings, lists, tables and cells. Excel: cells, formulas, new rows and sheets (`set-cells`, `add-rows`, `add-sheet`); CSV: cells and rows. PowerPoint: the words of slides and notes (`replace` only). Read the document first (read-document) and name its sections by their keys, a slide too. A part of a text file, Markdown too, is changed with `edit`.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: [
    ...["word", "docx", "edit", "replace", "paragraph", "table", "modify"],
    ...["excel", "xlsx", "csv", "cell", "formula", "row", "sheet", "powerpoint", "pptx", "slide"],
  ],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Uri,
    edits: s.array(DocumentEditSchema, {
      minItems: 1,
      maxItems: MAX_EDITS,
      description:
        "The changes, made in this order, all of them or none. A section keeps its key through them",
    }),
  }),
  output: s.object({
    uri: s.string(),
    size: Count,
    changed: described(Count, "How many places changed"),
    version: described(
      s.enum(["kept", "none"]),
      "Whether a version of the file as it was is kept (the versions commands bring it back)",
    ),
    stale: s.optional(
      s.integer({
        minimum: 0,
        description:
          "How many formulas depend on the changed cells: Excel works them out again when the file is opened, and until then they are read as formulas, without a result. Tell the person so",
      }),
    ),
    left: Left,
  }),
  errors: {
    ...storage,
    "not-a-file": NotAFile,
    "not-a-document": NotADocument,
    unreadable: Unreadable,
    ...notEdited,
    ...notWritten,
  },
});

/** Makes a document of the type its name says (`.docx`, `.xlsx`, `.pptx`) from Markdown. */
export const NewDocument = command("new-document", {
  title: "Make a document",
  description:
    "Makes a PDF (.pdf), a Word document (.docx), an Excel workbook (.xlsx) or a PowerPoint presentation (.pptx) from Markdown, by the name it is given. A workbook has a sheet for each table, named by the heading over it; a presentation begins a slide with each heading of the first two levels. It overwrites no file.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: [
    "pdf",
    "word",
    "docx",
    "excel",
    "xlsx",
    "powerpoint",
    "pptx",
    "slides",
    "create",
    "export",
    "report",
    "letter",
    "convert",
  ],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Uri,
    markdown: s.string({
      minLength: 1,
      description:
        "What it says. A picture (PNG, JPEG or GIF; no GIF in a PDF) is named by its path from the document's folder, or by its resource URI",
    }),
    paper: optional(s.enum(["a4", "letter"]), "The paper of a PDF's pages: a4 when absent"),
    contents: optional(s.boolean(), "Begins a PDF with a table of contents"),
    chapters: optional(
      s.boolean(),
      "Begins a new page with each heading of the first level (PDF, Word)",
    ),
  }),
  output: s.object({ uri: s.string(), size: Count, left: Left }),
  errors: {
    ...storage,
    exists: Exists,
    "not-a-document": NotADocument,
    unreadable: Unreadable,
  },
});

/** Writes a file (creating its folders): `text`, or bytes as `base64`. */
export const WriteFile = command("write", {
  title: "Write a file",
  description:
    "Writes a file with the given text or bytes, creating its folders. It replaces what the file holds.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: ["save", "create", "edit", "change", "content"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Uri,
    text: optional(s.string(), "The file's text"),
    base64: optional(s.string(), "The file's bytes, as base64 (instead of text)"),
  }),
  output: s.object({ uri: s.string(), size: Count }),
  errors: {
    ...storage,
    "no-content": error(
      { uri: s.string() },
      "Give the text or the bytes (base64) to write to {uri}",
    ),
  },
});
/** Replaces exact texts of a text file and leaves the rest as it is, byte for byte. All of them are
 * made, in their order, or none: a text that is not there, or is there more than once, stops it. */
export const EditFile = command("edit", {
  title: "Edit a part of a file",
  description:
    "Replaces exact texts of a text file, and leaves the rest as it is. Prefer it to writing the whole file again when a part of it changes. Read the file first. A Word document is changed with edit-document.",
  categories: ["Files"],
  tags: ["files.write.content"],
  keywords: ["change", "replace", "patch", "modify", "fix", "code"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Uri,
    edits: s.array(
      s.strict({
        old: s.string({
          minLength: 1,
          description:
            "The text to replace, exactly as the file has it, with enough around it to be there once",
        }),
        new: s.string({ description: "The text in its place; empty: it is removed" }),
        all: s.optional(s.boolean({ description: "Replace it everywhere it is" })),
      }),
      { minItems: 1, maxItems: MAX_EDITS, description: "What to replace, in this order" },
    ),
  }),
  output: s.object({
    uri: s.string(),
    size: Count,
    replaced: s.integer({ minimum: 0, description: "How many places changed" }),
  }),
  errors: {
    ...storage,
    "not-a-file": NotAFile,
    "not-text": error(
      { uri: s.string() },
      "{uri} is not a text in UTF-8. A Word document is changed with `edit-document`",
    ),
    "not-there": notEdited["not-there"],
    "several-there": notEdited["several-there"],
    "changed-meanwhile": notWritten["changed-meanwhile"],
  },
});
export const StatFile = command("stat", {
  title: "What is at a URI",
  description: "Says whether a file or a folder is at an address, with its size, type and date.",
  categories: ["Files"],
  tags: ["files.read.info"],
  keywords: ["exists", "size", "date", "metadata"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Uri }),
  output: s.union([
    s.object({ ...EntryFields, exists: s.literal(true) }),
    s.object({ uri: s.string(), exists: s.literal(false) }),
  ]),
  errors: storage,
});
/** A folder's entries; with no `uri`, the projects (each a root folder). */
export const ListFiles = command("list", {
  title: "List a folder",
  description: "Lists the files and folders in a folder, or the projects when no folder is given.",
  categories: ["Files"],
  tags: ["files.read.info"],
  keywords: ["browse", "directory", "ls", "folder"],
  access: "read",
  embed: "at-once",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: optional(s.string(), "A folder; the projects when absent") }),
  output: s.object({ entries: s.array(EntrySchema) }),
  errors: storage,
});
/** What finds files by their names for the workbench's `FindThings` (`Findable.id`): who searches
 * the files by what they say leaves it out. */
export const FILES_FOUND = key("files");
/** And what finds the entries of the chosen files' menu: they are nothing that one keeps. */
export const FILE_ACTIONS_FOUND = key("file-actions");
/** Every file, to find one by its name: dot files, dot folders and `node_modules` left out, at most
 * 10,000 of each project, those of the outer folders first. A project whose storage is out of
 * reach has none. */
export const FindFiles = command("find-files", {
  title: "Files of the projects",
  categories: ["Files"],
  tags: ["files.read.info"],
  access: "read",
  input: s.strict({}),
  output: s.object({
    projects: s.array(
      s.object({
        uri: s.string(),
        name: s.string(),
        paths: described(s.array(s.string()), "Each file's path in the project"),
        truncated: described(s.boolean(), "Whether the project has more files than these"),
        copy: optional(
          s.string(),
          "What it is a copy of files as, in the interface language, where nobody writes: a deployment, a version",
        ),
      }),
    ),
  }),
});
export const MimeType = command("mime-type", {
  title: "MIME type",
  description: "Says the media type of a file, from its name.",
  categories: ["Files"],
  tags: ["files.read.info"],
  keywords: ["type", "format", "extension"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Uri }),
  output: s.object({ mimeType: s.string() }),
  errors: { "bad-uri": BadUri },
});

// ---- the operations on files (apps/files' files commands): run by the explorer's menus and keys,
// the views' buttons, the JSON API and agents alike. A command with no `uri` acts on the
// `FileSelection` (the explorer's, when it is there). One that would ask (a name, a confirmation,
// a clash) takes the answer as an argument too, so a caller with no page never answers a dialog.

/** What to do when the target has an entry of that name: replace it, keep both (a free name),
 * skip it. Asked in a dialog when absent. */
export type OnClash = "replace" | "keep" | "skip";
const OnClashSchema = optional(
  s.enum(["replace", "keep", "skip"]),
  "When the target has an entry of that name; asked in a dialog when absent",
);
const Transfer = s.strict({
  from: described(s.array(s.string()), "The entries' URIs"),
  to: described(s.string(), "The target folder"),
  onClash: OnClashSchema,
});

/** What the person picked, from whoever shows files (the explorer provides it, for each caller: every
 * member has their own).
 * The files commands work without one: they then need their `uri`. */
export interface FileSelectionApi {
  /** The entries picked last (an explorer's or a panel's selection). */
  selection(): Promise<string[]>;
  /** Where new entries go when nothing is picked (a panel's folder), if anywhere. */
  folder(): Promise<string | undefined>;
  /** Shows `uri` to the person (selects it, its folders open); the view's surface id. */
  reveal(uri: string): Promise<string>;
  /** Entries moved (a rename, a mount point changed): what showed `from` follows to `to`. */
  moved(from: string, to: string): Promise<void>;
  /** Entries gone (deleted, unmounted): what showed them forgets them or closes. */
  removed(uris: string[]): Promise<void>;
  /** The mounts changed: list them again. */
  refresh(): Promise<void>;
}
export const FileSelection = adapter<FileSelectionApi>("selection");

/** A point: what a fragment does once a member's command renamed or moved files, provided on the
 * workspace. */
export const FileMoves = adapter<FileMovesApi>("moves");
export type { FileMove, FileMovesApi } from "./moves.js";

/** A point: where else a delete takes files away (the other copy of synchronized folders), provided
 * on the workspace; the question before a delete says it. */
export interface FileDeletesApi {
  /** The other files and folders (URIs) that go with `uris`, of those whoever asks may see. */
  also(uris: readonly string[], by: AskedBy): Promise<readonly string[]>;
}
export const FileDeletes = adapter<FileDeletesApi>("deletes");

// ---- opening --------------------------------------------------------------------------------
const AskedEditor = optional(s.string(), "The editor (its provider id); asked when absent");

/** A file in its default editor (or `editor`, a provider id), revealed in the explorer; a folder
 * is revealed and expanded; a view URI (`resource+<view>://…`) in a read-only viewer of what
 * the view gives, reloaded when its file changes. */
export const OpenResource = command("open", {
  title: "Open",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: s.strict({
    uri: Target("The file, folder or view URI; the selection's when absent"),
    editor: optional(s.string(), "An editor (its provider id); the file's default when absent"),
    reveal: optional(s.boolean(), "false: not revealed in the explorer"),
    focus: optional(s.boolean(), "false: opened, but not brought to the front"),
    section: optional(s.string(), "The key of a section of the file: its place is in the answer"),
  }),
  output: s.object({
    surfaceId: s.string(),
    place: s.optional(SectionPlaceSchema),
  }),
  errors: opening,
});
/** Shows a file to read, beside what is around it: in a slot of another view (a note's
 * `![Plan](plan.pdf)`), or by itself. */
export const ShowFile = command("show-file", {
  title: "Show a file",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  embed: "at-once",
  input: s.strict({
    uri: Uri,
    section: optional(s.string(), "The key of the section to show, of a text; all when absent"),
  }),
  output: Shown,
  errors: { ...storage, "not-found": NotFound, "not-a-file": NotAFile },
});
/** Picks one of the file's editors in a dialog (or `editor`). */
export const OpenWith = command("open-with", {
  title: "Open With…",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: s.strict({ uri: Target("The file; the selection's when absent"), editor: AskedEditor }),
  output: s.union([Shown, Cancelled]),
  errors: opening,
});
/** Asks for a URI (or takes `path`) and opens it. */
export const OpenFile = command("open-file", {
  title: "Open File…",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: s.strict({ path: optional(s.string(), "The resource URI to open; asked when absent") }),
  output: s.union([Shown, Cancelled]),
  errors: opening,
});
/** The editors that take a file, best first: each fragment declares its own (`provide(…, {
 * view: Editor, mime, extensions, title })`); `name` is its title in the interface language. */
export const EditorsFor = command("editors-for", {
  title: "Editors for a file",
  categories: ["Files"],
  tags: ["files.read.info"],
  access: "read",
  input: s.strict({ uri: Uri }),
  output: s.object({
    editors: s.array(
      s.object({ id: s.string(), name: s.string(), source: s.string(), default: s.boolean() }),
    ),
  }),
  errors: { "bad-uri": BadUri },
});
/** The views a file offers (`resource+<view>://…`), for "Open as…": each opens by its URI. */
export const ViewsOf = command("views-of", {
  title: "Views of a file",
  description:
    "Lists the forms a file can be read in besides its own, such as a page made from Markdown, each with its address.",
  categories: ["Files"],
  tags: ["files.read.info"],
  keywords: ["convert", "format", "open as"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Uri }),
  output: s.object({ views: s.array(s.string()) }),
  errors: { "bad-uri": BadUri },
});
/** Makes `editor` (asked when absent) the default of the file's extension. */
export const ConfigureDefaultEditor = command("configure-default-editor", {
  title: "Configure Default Editor…",
  categories: ["Files"],
  tags: ["files.manage"],
  input: s.strict({ uri: Target("The file; the selection's when absent"), editor: AskedEditor }),
  output: s.union([s.object({ pattern: s.string(), editor: s.string() }), Cancelled]),
  errors: {
    ...asking,
    "bad-uri": BadUri,
    "no-selection": NoSelection,
    "not-its-editor": NotItsEditor,
  },
});

// ---- creating, renaming, deleting -----------------------------------------------------------

/** What putting files into a folder may fail with. */
const uploading = {
  ...storage,
  ...asking,
  "no-project": NoProject,
  "not-a-folder": NotAFolder,
  "not-a-name": NotAName,
} as const;
const UploadFolders = optional(
  s.array(s.string()),
  'Folders to make, also with no file in them ("photos/empty")',
);
/** The largest file a folder takes from a computer, and gives back to it, in bytes: what the content
 * route of a host takes in one request. */
export const LARGEST_FILE = 100 * 1024 * 1024;
/** Writes files into the folder at `uri` (a file's: its folder; none: the selection's). The page's
 * Upload item picks them: it sends the small ones here as base64, and names the others with their
 * size; those it then writes, as bytes, where the answer says they wait (`waiting`). */
export const Upload = command("upload", {
  title: "Upload Files…",
  categories: ["Files"],
  tags: ["files.write.organize"],
  input: s.strict({
    uri: Target("The folder (a file's: its folder); the selection's when absent"),
    files: described(
      s.array(
        s.object({
          name: s.string(),
          base64: s.optional(s.string()),
          size: s.optional(s.number()),
        }),
      ),
      'The files: each its name, or its path in the folder ("photos/a.jpg"), and its bytes as base64; one that is larger than 8 MB its size instead, and its bytes are then written to the content route',
    ),
    folders: UploadFolders,
    onClash: OnClashSchema,
  }),
  output: s.object({
    uris: s.array(s.string()),
    waiting: optional(
      s.array(s.object({ name: s.string(), uri: s.string() })),
      "The files named without their bytes: where to write them",
    ),
  }),
  errors: uploading,
});
/** The name each file or folder of an upload gets in the folder: what is there already is asked
 * about once for all. For a page that then sends the files in several uploads. */
export const PlaceFiles = command("place-files", {
  title: "Names for an upload",
  categories: ["Files"],
  tags: ["files.write.organize"],
  input: s.strict({
    uri: Target("The folder (a file's: its folder); the selection's when absent"),
    files: described(s.array(s.string()), "The files' names or paths in the folder"),
    folders: UploadFolders,
    onClash: OnClashSchema,
  }),
  output: s.object({
    folder: s.string(),
    names: s.record(s.string()),
  }),
  errors: uploading,
});
/** A file's name and bytes (base64), which the page's Download item saves; of a large one its URI,
 * whose bytes the page reads from the content route. */
export const Download = command("download", {
  title: "Download",
  categories: ["Files"],
  tags: ["files.read.content"],
  access: "read",
  input: s.strict({ uri: Target("The file; the selection's when absent") }),
  output: s.object({
    name: s.string(),
    base64: s.optional(s.string()),
    uri: optional(s.string(), "Of a file larger than 8 MB, in place of base64"),
  }),
  errors: {
    ...storage,
    "no-selection": NoSelection,
    "not-a-file": NotAFile,
    "too-large": TooLarge,
  },
});
/** What creating an entry may fail with. */
const creating = {
  ...storage,
  ...asking,
  "no-project": NoProject,
  "not-a-name": NotAName,
  exists: Exists,
} as const;
/** In the folder `uri` (or the selection's), named `name` (asked when absent); a file opens. */
export const NewFile = command("new-file", {
  title: "New File…",
  description:
    "Makes a new empty file in a folder and opens it. The name is asked for when it is not given.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["create", "add"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: optional(s.string(), "The folder (resource://<project>/<path>)"),
    name: optional(s.string(), "The file's name; asked in a dialog when absent"),
  }),
  output: s.union([AtUri, Cancelled]),
  errors: { ...creating, "no-editor": NoEditor, "not-its-editor": NotItsEditor },
});
export const NewFolder = command("new-folder", {
  title: "New Folder…",
  description: "Makes a new folder. The name is asked for when it is not given.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["create", "add", "directory"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: optional(s.string(), "The parent folder (resource://<project>/<path>)"),
    name: optional(s.string(), "The folder's name; asked in a dialog when absent"),
  }),
  output: s.union([AtUri, Cancelled]),
  errors: creating,
});
export const Rename = command("rename", {
  title: "Rename…",
  description:
    "Gives a file or a folder another name in the same folder. The name is asked for when it is not given.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["name", "change", "title"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Target("The entry; the selection's when absent"),
    name: optional(s.string(), "The new name; asked in a dialog when absent"),
  }),
  output: s.union([AtUri, Cancelled]),
  errors: {
    ...storage,
    ...asking,
    "no-selection": NoSelection,
    "not-a-name": NotAName,
    exists: Exists,
    "cannot-move": CannotMove,
    "rename-root": error({ uri: s.string() }, "A project's root is not renamed"),
  },
});
/** Moves `from` to `to` (into it when `to` is a folder); open editors follow. */
export const Move = command("move", {
  title: "Move",
  description:
    "Moves one file or folder to another address, or into a folder. Open editors follow it.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["relocate", "reorganize", "rename"],
  expose: ["agent", "mcp"],
  input: s.strict({ from: Uri, to: described(s.string(), "The target folder, or the new URI") }),
  output: AtUri,
  errors: {
    ...transferring,
    exists: Exists,
    "not-moved": error({ uri: s.string() }, "{uri} was not moved"),
  },
});
const Deletion = s.union([
  s.object({
    deleted: s.array(s.string()),
    trashed: optional(s.array(s.string()), "How restore-from-trash names what went there"),
    failed: optional(s.array(s.string()), "Those that could not be deleted; the others are"),
  }),
  Cancelled,
]);
const deleting = {
  ...storage,
  ...asking,
  "no-selection": NoSelection,
  "delete-root": error({ uri: s.string() }, "{uri} is a project's root (Unmount it instead)"),
  "not-deleted": error({ uri: s.string() }, "Cannot delete {uri}"),
};
/** Moves `uri` (or `uris`, or the selection) to the trash of its storage, and offers Undo; its open
 * editors close. It asks first, with "Delete for Good" as another answer, unless `confirm` is false or
 * the setting "Confirm delete" is off. */
export const Delete = command("delete", {
  title: "Delete",
  description:
    "Moves files or folders to the trash, from where the person can bring them back for 30 days.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["remove", "erase", "trash"],
  expose: ["agent", "mcp"],
  input: s.strict({
    uri: Target("The entry; the selection's when absent"),
    uris: s.optional(Uris),
    confirm: optional(
      s.boolean(),
      "false: does not ask once more, for an agent whose call was approved already",
    ),
    notice: optional(s.boolean(), "false: no notice with Undo, for a command that offers its own"),
  }),
  output: Deletion,
  errors: deleting,
});
/** Deletes `uri` (or `uris`, or the selection) with no trash, after a question; `confirm: false`
 * asks nothing, unless an agent calls. */
export const DeleteForGood = command("delete-for-good", {
  title: "Delete for Good…",
  categories: ["Files"],
  tags: ["trash.write"],
  access: "write",
  input: {
    uri: s.optional(s.string({ description: "The entry; the selection's when absent" })),
    uris: s.optional(Uris),
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: Deletion,
  errors: deleting,
});

// ---- the trash (statewalker-platform#902) -----------------------------------------------------

/** The folder at a storage's root that keeps what was deleted: hidden from every caller. */
export const TRASH = ".statewalker-trash";
/** Something went to a trash, came back or was erased. */
export const TrashChanged = change<Record<never, never>>("trash-changed");
export const TRASH_TYPE = key("trash");

const TrashRefs = s.array(s.string({ maxLength: 300 }), {
  description: "Entries, as `list-trash` names them",
});
const NotInTrash = error({}, "It is no longer in the trash");
const NotYours = error({ name: s.string() }, "You may not change {name}");
const TrashedSchema = s.object({
  ref: s.string(),
  uri: s.string({ description: "Where it was" }),
  kind: s.enum(["file", "directory"]),
  size: s.number({ description: "In bytes" }),
  deleted: s.number({ description: "When (ms)" }),
  gone: s.number({ description: "When it goes for good (ms)" }),
  by: s.optional(s.string({ description: "Who deleted it" })),
});
/** An entry of the trash. */
export type Trashed = Infer<typeof TrashedSchema>;
/** What was deleted and can come back, of every storage, the newest first: only what was where the
 * caller may look. */
export const ListTrash = command("list-trash", {
  title: "List the Trash",
  categories: ["Files"],
  tags: ["trash.read"],
  access: "read",
  input: {},
  output: s.object({ entries: s.array(TrashedSchema) }),
});
/** Puts entries back where they were; one whose name was taken since goes beside it ("a copy.md"). */
export const RestoreFromTrash = command("restore-from-trash", {
  title: "Restore from the Trash",
  categories: ["Files"],
  tags: ["trash.write"],
  access: "write",
  input: { refs: TrashRefs },
  output: s.object({
    restored: s.array(s.string()),
    left: s.optional(s.integer({ description: "How many did not come back" })),
  }),
  errors: {
    ...storage,
    "not-in-trash": NotInTrash,
    "not-yours": NotYours,
    taken: error({ name: s.string() }, "Another {name} is there now: rename it first"),
    covered: error(
      { name: s.string() },
      "Another storage is at the place of {name} now: unmount it first",
    ),
    "not-restored": error({ name: s.string() }, "{name} did not come back"),
  },
});
/** Erases entries for good, or all that the caller may change, after a question. */
export const EmptyTrash = command("empty-trash", {
  title: "Empty Trash…",
  categories: ["Files"],
  tags: ["trash.write"],
  access: "write",
  input: {
    refs: s.optional(TrashRefs),
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({ erased: s.integer() }),
  errors: { ...storage, ...asking, "not-in-trash": NotInTrash, "not-yours": NotYours },
});
/** Opens the caller's view of the trash. */
export const ShowTrash = command("show-trash", {
  title: "Trash",
  categories: ["Files"],
  tags: ["trash", "files"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string() }),
});

/** A copy beside it, under a free name ("a copy.md"). */
export const Duplicate = command("duplicate", {
  title: "Duplicate",
  description: "Makes a copy of a file or a folder beside it, under a free name.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["copy", "clone"],
  expose: ["agent", "mcp"],
  input: s.strict({ uri: Target("The entry; the selection's when absent") }),
  output: AtUri,
  errors: {
    ...transferring,
    "no-selection": NoSelection,
    "not-duplicated": error({ uri: s.string() }, "{uri} was not duplicated"),
  },
});

// ---- the clipboard, copy-to and move-to ---------------------------------------------------
const Picked = s.strict({
  uri: Target("The entry; the selection's when absent"),
  uris: s.optional(Uris),
});
export const Copy = command("copy", {
  title: "Copy",
  categories: ["Files"],
  tags: ["files.write.organize"],
  access: "read",
  input: Picked,
  output: Clipboard,
  errors: { "no-selection": NoSelection },
});
export const Cut = command("cut", {
  title: "Cut",
  categories: ["Files"],
  tags: ["files.write.organize"],
  input: Picked,
  output: Clipboard,
  errors: { "no-selection": NoSelection },
});
/** The clipboard into the folder `uri` (or the selection's); a copy into its own folder takes a
 * free name. */
export const Paste = command("paste", {
  title: "Paste",
  categories: ["Files"],
  tags: ["files.write.organize"],
  input: s.strict({
    uri: Target("The folder (a file's: its folder); the selection's when absent"),
    onClash: OnClashSchema,
  }),
  output: Done,
  errors: {
    ...transferring,
    "no-project": NoProject,
    "nothing-to-paste": error({}, "Nothing to paste: copy or cut first"),
  },
});
/** Entries into the folder `to`, across projects too; a folder never goes inside itself. */
export const CopyTo = command("copy-to", {
  title: "Copy to a folder",
  description: "Copies files and folders into a folder, across projects too.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["duplicate", "many"],
  expose: ["agent", "mcp"],
  input: Transfer,
  output: Done,
  errors: transferring,
});
export const MoveTo = command("move-to", {
  title: "Move to a folder",
  description: "Moves several files and folders into a folder, across projects too.",
  categories: ["Files"],
  tags: ["files.write.organize"],
  keywords: ["relocate", "reorganize", "many"],
  expose: ["agent", "mcp"],
  input: Transfer,
  output: Done,
  errors: transferring,
});

/** The URI, as a notification (the page copies it). */
export const CopyPath = command("copy-path", {
  title: "Copy Path",
  categories: ["Files"],
  tags: ["files"],
  access: "read",
  input: s.strict({ uri: Target("The entry; the selection's when absent") }),
  output: AtUri,
  errors: { "no-selection": NoSelection },
});

// ---- storages -------------------------------------------------------------------------------
/** The longest project name a mount takes. */
export const MAX_MOUNT_NAME = 40;
const MountPoint = optional(
  s.string(),
  'Where its files are: resource://<mount point>/… ("notes", "cloud/team")',
);

/** Mounts a storage as the project `name` (its id), shown as `title`, its files at
 * `resource://<mountPoint>/…` (both `name` when absent). */
export const Mount = command("mount", {
  title: "Mount a project",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: s.strict({
    name: described(
      s.string({ pattern: new RegExp(`^[a-z0-9][a-z0-9-]{0,${MAX_MOUNT_NAME - 1}}$`) }),
      `The project's name: a-z, 0-9 and "-" (1 to ${MAX_MOUNT_NAME} characters)`,
    ),
    backend: described(s.string(), 'Its storage\'s backend ("sqlite", "node", "page-opfs", …)'),
    root: optional(s.string(), "The backend's root (a directory, a database)"),
    handle: optional(s.string(), "A picked folder's handle (page-local)"),
    title: optional(s.string(), "Its name for people; `name` when absent"),
    mountPoint: MountPoint,
  }),
  output: Names,
  errors: {
    mounted: MountedAlready,
    "not-a-mount-point": NotAMountPoint,
    "mount-point-taken": MountPointTaken,
  },
});
/** Renames a mount for people (`title`), or moves it to another mount point: its open editors
 * close, as for a move. */
export const EditMount = command("edit-mount", {
  title: "Edit Mount",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: s.strict({
    name: described(s.string(), "The mount's project name"),
    title: optional(s.string(), "Its new name for people"),
    mountPoint: MountPoint,
  }),
  output: s.object({ name: s.string(), title: s.string(), mountPoint: s.string() }),
  errors: {
    "no-mount": NoMount,
    "not-a-mount-point": NotAMountPoint,
    "mount-point-taken": MountPointTaken,
  },
});
/** Takes a project out of the workspace (its files stay in their storage). */
export const Unmount = command("unmount", {
  title: "Unmount…",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: s.strict({
    name: optional(s.string(), "The mount's project name"),
    uri: optional(s.string(), "A resource of the mount (its root, say)"),
    confirm: optional(
      s.boolean(),
      "false: does not ask once more, for an agent whose call was approved already",
    ),
  }),
  output: Names,
  errors: { ...asking, "bad-uri": BadUri, "no-mount": NoMount },
});

const ParameterSchema = s.object({
  name: s.string(),
  label: s.string(),
  type: s.enum(["text", "password", "checkbox", "select", "folder"]),
  required: s.boolean(),
  placeholder: s.optional(s.string()),
  help: s.optional(s.string()),
  default: s.optional(s.union([s.string(), s.boolean()])),
  options: s.optional(s.array(s.object({ value: s.string(), label: s.string() }))),
});
const StorageTypeSchema = s.object({
  id: s.string(),
  title: s.string(),
  icon: s.string(),
  help: s.optional(s.string()),
  backend: s.string(),
  parameters: s.array(ParameterSchema),
});
/** A kind of storage as `ListStorageTypes` answers it, in the interface language. */
export type StorageTypeInfo = Infer<typeof StorageTypeSchema>;

/** The kinds of storage that can be mounted here, with their parameters: those whose backend the
 * host has, and those a browser's page keeps. */
export const ListStorageTypes = command("storage-types", {
  title: "Storage Types",
  description: "Lists the kinds of storage that can be mounted here, with their parameters.",
  categories: ["Files"],
  tags: ["storages.read"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({}),
  output: s.object({ types: s.array(StorageTypeSchema) }),
});

/** Whether a storage answers: one listing of its root. */
const StorageStatus = s.union([
  s.object({ ok: s.literal(true) }),
  s.object({ ok: s.literal(false), error: s.string() }),
]);
const Mounted = s.object({
  name: s.string(),
  title: s.string(),
  mountPoint: s.string(),
  uri: s.string(),
  type: s.string(),
  status: StorageStatus,
});
/** A mount as the commands that change it answer it. */
export type MountedStorage = Infer<typeof Mounted>;

const Values = optional(
  s.record(s.union([s.string(), s.boolean()])),
  "The storage's parameters by name (storage-types lists them); asked in a dialog when absent",
);
const Ask = optional(
  s.boolean(),
  "Show the form, filled with what is given; false: never. By default, when no values are given",
);
const NoType = error({ type: s.string() }, 'No storage type "{type}" here');
const MissingParameter = error({ name: s.string(), label: s.string() }, "{label} is needed");
const BadParameter = error({ name: s.string(), reason: s.string() }, "{reason}");
const VaultRefused = error({ reason: s.string() }, "The secret was not stored: {reason}");
const MountName = optional(s.string(), "The mount's name");
const MountUri = optional(s.string(), "A resource of the mount (its root, say)");
const forming = {
  ...asking,
  "bad-uri": BadUri,
  "no-storage-type": NoType,
  "missing-parameter": MissingParameter,
  "bad-parameter": BadParameter,
  "vault-refused": VaultRefused,
  "not-a-mount-point": NotAMountPoint,
  "mount-point-taken": MountPointTaken,
} as const;

/** Mounts a storage in any folder: asks for its parameters in a dialog unless `values` are given.
 * It stays mounted when it does not answer (`status`): `ConfigureMount` and `Reconnect` mend it. */
export const MountStorage = command("mount-storage", {
  title: "Mount Storage…",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: s.strict({
    type: optional(s.string(), "The kind of storage (storage-types lists them); asked when absent"),
    uri: optional(s.string(), "The folder to mount it in; the top of the tree when absent"),
    mountPoint: MountPoint,
    title: optional(s.string(), "Its name for people"),
    name: optional(
      s.string({ pattern: new RegExp(`^[a-z0-9][a-z0-9-]{0,${MAX_MOUNT_NAME - 1}}$`) }),
      "The mount's own name, which never changes; made from its type and title when absent",
    ),
    values: Values,
    ask: Ask,
  }),
  output: s.union([Mounted, Cancelled]),
  errors: { ...forming, mounted: MountedAlready },
});

/** Changes a mounted storage's name, place and parameters: asks for them in a dialog unless one
 * is given. A password left out or empty keeps the stored one, unless the store it opens changed. */
export const ConfigureMount = command("configure-mount", {
  title: "Configure Storage…",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: s.strict({
    name: MountName,
    uri: MountUri,
    title: optional(s.string(), "Its new name for people"),
    mountPoint: MountPoint,
    values: Values,
    ask: Ask,
  }),
  output: s.union([Mounted, Cancelled]),
  errors: {
    ...forming,
    "no-mount": NoMount,
    "secret-again": error(
      { name: s.string(), label: s.string() },
      "Another store or account needs its secret again: {label}",
    ),
  },
});

/** Connects a mounted storage again: what was kept of it is dropped, it is opened anew and listed. */
export const Reconnect = command("reconnect", {
  title: "Reconnect",
  description: "Opens a mounted storage anew, after it was out of reach or changed elsewhere.",
  categories: ["Files"],
  tags: ["storages.run"],
  expose: ["agent", "mcp"],
  input: s.strict({ name: MountName, uri: MountUri }),
  output: Mounted,
  errors: { "bad-uri": BadUri, "no-mount": NoMount },
});

// ---- the project change stream (statewalker-root#857, ADR projects-natures-builders-and-history 8)

/** One batch of changes: the resources it touched, in order of arrival. `runtime`: written inside
 * the runtime (reported at once); `outside`: seen by the host's watcher or a scan. */
export interface ChangeBatch {
  seq: number;
  origin: "runtime" | "outside";
  uris: string[];
}
const ChangeBatchSchema = s.object({
  seq: Count,
  origin: s.enum(["runtime", "outside"]),
  uris: s.array(s.string()),
}) satisfies Schema<ChangeBatch>;

/** The workspace's change stream. Consumers re-read what changed through the porcelain, as their
 * caller; a stream read for a caller holds only the URIs they see. */
export interface ProjectChangesApi {
  /** Hears each batch as it comes; returns the function that stops it. */
  subscribe(listener: (batch: ChangeBatch) => void, options?: { caller?: string }): () => void;
  /** The batches after `seq` still kept (the last 1000), and the newest seq. */
  since(seq: number, options?: { caller?: string }): { seq: number; batches: ChangeBatch[] };
  /** The seq of the last batch that touched `uri` or anything under it (0: none since the
   * runtime woke): a version to key what is derived from a folder by. */
  version(uri: string): number;
  /** Who made the last change of `uri` the runtime heard of since it woke; undefined when
   * it was the runtime's own work, or came from outside. */
  writer(uri: string): { user: string; agent?: string } | undefined;
  /** Watches the storage that holds `uri` for changes from outside until the returned function
   * runs (counted: the last close stops it). How: the host's watcher, else a scan. */
  open(uri: string): Promise<{ close(): void; watching: "watcher" | "scan" }>;
}
export const ProjectChanges = adapter<ProjectChangesApi>("changes");

/** Why a project's manifest was not changed: the caller sees no project there, or its manifest is
 * not a JSON object, which only a person can put right. */
export type ManifestRefusal = "not-a-project" | "bad-manifest";

/** The projects' manifests, as commands change them for a caller. */
export interface ProjectManifestsApi {
  /** Writes `change` of the manifest of the project at `uri` (its folder), one change at a time;
   * a declared project without a manifest gets one. Undefined when it is done. Throws where the
   * caller may not write it. */
  update(
    uri: string,
    change: (manifest: ProjectManifest) => ProjectManifest,
    options?: { caller?: string },
  ): Promise<ManifestRefusal | undefined>;
}
export const ProjectManifests = adapter<ProjectManifestsApi>("manifests");

/** The batches after `since` (all those kept when absent) and the newest seq, as the caller sees
 * them. */
export const Changes = command("changes", {
  title: "Changes",
  description: "Lists the latest changes of files: which were added, changed or removed.",
  categories: ["Files"],
  tags: ["files.read.info"],
  keywords: ["history", "recent", "modified", "watch"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    since: optional(s.number(), "The seq of the last batch seen; all kept when absent"),
  }),
  output: s.object({ seq: Count, batches: s.array(ChangeBatchSchema) }),
});
/** Watches the storage of `uri` for outside changes (`open: false`: stops this runtime's watch);
 * answers how. */
export const WatchFiles = command("watch", {
  title: "Watch files",
  categories: ["Files"],
  tags: ["files.read.info"],
  access: "read",
  input: s.strict({ uri: Uri, open: optional(s.boolean(), "false: stop this runtime's watch") }),
  output: s.object({ watching: s.enum(["watcher", "scan", "none"]) }),
  errors: storage,
});

// ---- projects (statewalker-root#857, ADR projects-natures-builders-and-history 2-7, 9-10) -----

/** Where a folder's project configuration is, under the folder. */
export const MANIFEST = ".project/manifest.json";

/** A project as the commands answer it (core.sdk's `ProjectData`): its manifest is what its
 * folder holds, any JSON object. */
const ProjectSchema = s.object({
  uri: s.string(),
  name: s.string(),
  declared: s.boolean(),
  manifest: s.optional(s.record(s.unknown())),
  damaged: s.optional(
    s.boolean({ description: "Its manifest is not a JSON object: a person is to put it right" }),
  ),
  natures: s.array(s.string()),
  missing: s.array(s.string()),
  settings: s.record(s.unknown()),
});

/** Every project the caller sees (under `under`, a folder, when given). */
export const Projects = resultOf<{ projects: ProjectData[] }>()(
  command("projects", {
    title: "Projects",
    description: "Lists the projects, with their names and folders.",
    categories: ["Files"],
    tags: ["projects.read"],
    keywords: ["workspace", "folders"],
    access: "read",
    expose: ["agent", "mcp"],
    input: s.strict({ under: optional(s.string(), "Only projects under this folder") }),
    output: s.object({ projects: s.array(ProjectSchema) }),
  }),
);
/** The project holding a resource, if any. */
export const ProjectOf = resultOf<{ project?: ProjectData }>()(
  command("project-of", {
    title: "Project of a resource",
    description: "Finds the project that a file or a folder belongs to.",
    categories: ["Files"],
    tags: ["projects.read"],
    keywords: ["workspace", "owner"],
    access: "read",
    expose: ["agent", "mcp"],
    input: s.strict({ uri: Uri }),
    output: s.object({ project: s.optional(ProjectSchema) }),
    errors: { "bad-uri": BadUri },
  }),
);
/** "Open as project…": writes the folder's `.project/manifest.json` (its `name`, asked when
 * absent, and its `natures`, the detected ones suggested). Refused inside a project or for a
 * folder that holds one. */
export const OpenAsProject = resultOf<{ project: ProjectData } | { cancelled: true }>()(
  command("open-as-project", {
    title: "Open as Project…",
    description: "Makes a folder a project: gives it a name and says what kind of project it is.",
    categories: ["Files"],
    tags: ["projects.write"],
    keywords: ["create", "workspace", "manifest"],
    expose: ["agent", "mcp"],
    input: s.strict({
      uri: Target("The folder; the selection's when absent"),
      name: optional(s.string(), "The project's name; asked in a dialog when absent"),
      natures: optional(
        s.array(s.string()),
        "Its natures; the detected ones suggested when absent",
      ),
    }),
    output: s.union([s.object({ project: ProjectSchema }), Cancelled]),
    errors: {
      ...storage,
      ...asking,
      "no-folder": error({}, "Open as project: no folder"),
      "not-a-folder": NotAFolder,
      "already-a-project": error({ uri: s.string() }, "{uri} is already a project"),
      "inside-a-project": error(
        { uri: s.string(), project: s.string() },
        "{uri} is inside the project {project}",
      ),
      "holds-a-project": error(
        { uri: s.string(), project: s.string() },
        "{uri} holds the project {project}",
      ),
      "not-here": error({ uri: s.string() }, "{uri} cannot be a project here"),
    },
  }),
);

/** A project's files as a nature's detector reads them: paths under its folder ("package.json",
 * "src/main.ts"), a few levels deep and bounded, dot folders and node_modules named but not
 * entered. */
export interface ProjectListing {
  readonly paths: readonly string[];
  has(path: string): boolean;
}

/** A nature: what a project is, so which behaviour, fragments and builders apply. Its id is its
 * fragment's id or "<fragment id>/<name>" (a project naming an unknown one has that fragment
 * proposed). `detect` is cheap and synchronous, by convention over the files; its result is kept
 * for the project's change version. */
export interface NatureSpec {
  id: string;
  title?: string;
  /** The fragments a project of this nature needs (proposed to the owner when missing). */
  fragments?: readonly string[];
  detect?: (project: ProjectListing) => boolean;
}
/** Contributed through the registry, at the workspace level:
 * `provide(Nature, { level: "workspace", create: () => ({ id, detect }) })`. */
export const Nature = adapter<NatureSpec>("nature");

/** The natures contributed here, and (given a folder `uri`) those its files show. */
export const Natures = command("natures", {
  title: "Natures",
  description: "Lists the kinds of project known here, and those a folder looks like.",
  categories: ["Files"],
  tags: ["projects.read"],
  keywords: ["kind", "type", "detect"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ uri: optional(s.string(), "A folder: the natures its files show") }),
  output: s.object({
    natures: s.array(s.object({ id: s.string(), title: s.string(), source: s.string() })),
    detected: s.optional(s.array(s.string())),
  }),
  errors: storage,
});

/** Says what a project is, over what its files show, in its manifest: natures turned on, turned off,
 * or left to the files again. A declared project's natures are its declaration's. */
export const SetNatures = resultOf<{ project: ProjectData }>()(
  command("set-natures", {
    title: "Set the Kinds of a Project",
    description:
      "Says what kind of project a project is, over what its files show. The kinds decide which builders and tools it gets.",
    categories: ["Files"],
    tags: ["projects.write"],
    keywords: ["nature", "type", "enable", "disable", "configure"],
    access: "write",
    expose: ["agent", "mcp"],
    input: s.strict({
      uri: described(s.string(), "The project's folder"),
      natures: described(
        s.record(s.nullable(s.boolean())),
        "Each kind to change, by its id: true or false whatever the files show, null to let them decide again",
      ),
    }),
    output: s.object({ project: ProjectSchema }),
    errors: {
      ...storage,
      "not-a-project": error({}, "There is no such project"),
      "bad-manifest": error({}, "The project's manifest is damaged: it is to be put right by hand"),
      declared: error({}, "The workspace's configuration says what kind of project this is"),
    },
  }),
);

// ---- what other fragments know about files (statewalker/statewalker-root#1073): their progress,
// status, details, a preview and the actions they offer. Any number of fragments provide each
// adapter, at the workspace level:
//
//   provide(FileStatus, { level: "workspace", create: (ws) => ({ read: async (uris, { caller }) => … }) })
//
// and `FilesInfo` asks them all, for the caller. A view shared between members never holds an
// answer: whoever shows it asks as its member.

/** The most files one `FilesInfo` or `FileActionsFor` answers for. */
export const MAX_INFO = 500;

/** Who asks: the caller's token, for the adapters that take one (none: the runtime's own work).
 * Server-side only: never put it in an answer or a log. */
export interface AskedBy {
  caller?: string;
}
/** How a source is asked. */
export interface InfoAsked extends AskedBy {
  /** The files are shown one by one, with all there is to know (File Properties), not as a list's
   * rows: what takes reading a whole file is only worth telling then. */
  detailed?: boolean;
}

/** A fragment's knowledge about files. `read` answers for many at once, for whoever asks, by URI; a file or folder it knows nothing about is left out.
 * The URIs given are those the caller sees; what it says of a folder must not tell them of
 * entries hidden from them. One that takes longer than a few seconds is left out of the answer. */
export interface FileInfoSource<T> {
  read(uris: readonly string[], asked: InfoAsked): Promise<Readonly<Record<string, T>>>;
}

/** A command a status or an action runs: its id and its arguments. */
const Runs = {
  command: s.string({ description: "The command's id" }),
  args: s.optional(s.record(s.unknown())),
};

/** The same with the words of its button. */
const RunSchema = s.object({ title: s.string(), ...Runs });

const ProgressSchema = s.object({
  /** What is being done ("Building"). */
  label: s.string(),
  done: s.optional(s.number()),
  /** Absent when it is not known: the bar then only moves. */
  total: s.optional(s.number()),
  /** What shows more of it (its job), for those who may see that. */
  run: s.optional(RunSchema),
});
/** Work under way on a file. */
export type Progress = Infer<typeof ProgressSchema>;

/** A status's weight, the heaviest first: the one an explorer's row shows. "ok" is told only in
 * the file's details. */
export const SEVERITIES = ["error", "conflict", "warning", "changed", "ok"] as const;
export type Severity = (typeof SEVERITIES)[number];
/** What a version control says of a file, by its colour: the file's name in a list takes it, as in
 * the known development environments. An ignored one is greyed. */
export const TONES = ["added", "modified", "conflict", "ignored"] as const;
export type Tone = (typeof TONES)[number];
const StatusSchema = s.object({
  severity: s.enum(SEVERITIES),
  /** One or two words, for a badge ("Conflict", "3 changed"). */
  word: s.string(),
  /** A sentence saying what it means. */
  text: s.string(),
  /** One to three characters a list shows instead of the word ("M", "3"). A row shows such a sign
   * beside the heaviest status that has none. */
  sign: s.optional(s.string()),
  /** The colour of the sign and of the file's name in a list. */
  tone: s.optional(s.enum(TONES)),
  /** Told only where all there is to know of a file is, not in a list's row (its `tone`, if any,
   * still colours the name there). */
  detail: s.optional(s.boolean()),
  /** What the person can do about it. */
  run: s.optional(RunSchema),
});
/** Something a person may need to know about a file. */
export type FileStatusEntry = Infer<typeof StatusSchema>;

const FieldSchema = s.object({
  /** Its name among all sources' fields ("org.statewalker.image/dimensions"). */
  id: s.string(),
  title: s.string(),
  value: s.string(),
  /** Shown as a column of a file panel too. */
  column: s.optional(s.boolean()),
});
/** A detail of a file. */
export type Field = Infer<typeof FieldSchema>;

const PreviewSchema = s.object({
  /** The image to show: a resource the page reads through the content route. */
  uri: s.string(),
  /** An image's, or one a client half draws thumbnails of (`ClientRenderer.thumbnail`). */
  mime: s.string(),
});
/** A picture of a file. */
export type Preview = Infer<typeof PreviewSchema>;

const MarkSchema = s.object({
  icon: s.string({ description: "An icon's name" }),
  /** What the mark says of the file, in a few words ("Synchronized with Cloud/docs"). */
  title: s.string(),
  /** A few characters shown beside the icon where there is room ("main ↑2"). */
  text: s.optional(s.string()),
  /** The text's colour, green: all is well. Muted without it. */
  ok: s.optional(s.boolean()),
  /** Told only where all there is to know of a file is, not in a list's row. */
  detail: s.optional(s.boolean()),
  /** The box's lines. */
  lines: s.array(
    s.object({
      title: s.string(),
      value: s.optional(s.string()),
      /** Instead of a value, a time (ms): shown in the reader's own language and time zone. */
      time: s.optional(s.number()),
      /** What choosing the value runs: it shows the file the value names, say. */
      run: s.optional(s.object(Runs)),
    }),
  ),
  /** The box's buttons. */
  actions: s.array(RunSchema),
});
/** A lasting property of a file or a folder, such as a tie to another one: a small icon in its row,
 * which opens a box of details. What a person has to act on is a status instead. */
export type Mark = Infer<typeof MarkSchema>;

/** The groups of a file's context menu that an offered action stands in: `open` shows what is there,
 * `new` makes a file, `clipboard`, `change` changes the file, `transfer` moves or copies it, or keeps
 * it the same as another, `versions` is about earlier states of it, `project` is work on the project
 * or the storage, `about` tells or sets how it is treated. */
export type FileActionGroup =
  | "open"
  | "new"
  | "clipboard"
  | "change"
  | "transfer"
  | "versions"
  | "project"
  | "about";

const ActionSchema = s.object({
  title: s.string(),
  icon: s.optional(s.string()),
  destructive: s.optional(s.boolean()),
  /** The group of the menu it stands in; the menu's end when it names none, as those of fragments
   * built before there were any, or one the menu does not have. */
  group: s.optional(s.string()),
  /** The entry it is under, with the others of the same one ("Git"), instead of in the menu itself. */
  submenu: s.optional(s.object({ title: s.string(), icon: s.optional(s.string()) })),
  ...Runs,
});
/** An action on the files it was offered for: a context menu's item. */
export type FileAction = Infer<typeof ActionSchema> & { group: FileActionGroup };
export interface FileActionSource {
  /** The actions on all of `uris` together, for whoever asks. */
  offer(uris: readonly string[], by: AskedBy): Promise<readonly FileAction[]>;
}

export const FileProgress = adapter<FileInfoSource<Progress>>("file-progress");
export const FileStatus = adapter<FileInfoSource<readonly FileStatusEntry[]>>("file-status");
export const FileFields = adapter<FileInfoSource<readonly Field[]>>("file-fields");
export const FilePreview = adapter<FileInfoSource<Preview>>("file-preview");
export const FileMarks = adapter<FileInfoSource<readonly Mark[]>>("file-marks");
export const FileActions = adapter<FileActionSource>("file-actions");
/** The text a file is compared with while it is edited (the last commit's): an editor marks the
 * lines that differ. */
export const FileBaseline = adapter<FileInfoSource<string>>("file-baseline");

/** A source's answers changed for `uris`: what shows files asks again. A change of the files
 * themselves needs no announcement. */
export const FileInfoChanged = change<{ uris: string[] }>("file-info-changed");

const InfoSchema = s.object({
  uri: s.string(),
  progress: s.optional(ProgressSchema),
  /** The heaviest first. */
  statuses: s.array(StatusSchema),
  fields: s.array(FieldSchema),
  marks: s.optional(s.array(MarkSchema)),
  preview: s.optional(PreviewSchema),
});
/** What every source says about one file. */
export type FileInfoEntry = Infer<typeof InfoSchema>;

const InfoUris = s.array(s.string(), {
  maxItems: MAX_INFO,
  description: `Resource URIs, at most ${MAX_INFO}`,
});
/** What the installed fragments know about files (their previews only when `detailed`); one nobody knows anything about is left out. */
export const FilesInfo = command("info", {
  title: "What is known about files",
  description:
    "Tells what is known about files: their state, their progress, their properties and what they are about.",
  categories: ["Files"],
  tags: ["files.read.info"],
  keywords: ["metadata", "properties", "status", "details"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    uris: InfoUris,
    detailed: optional(s.boolean(), "Everything, a preview included, not only what a list shows"),
  }),
  output: s.object({ files: s.array(InfoSchema) }),
});
/** The text of a file's base version, from the first source that has one (`FileBaseline`); none when
 * the file has no such version. */
export const BaselineOf = command("baseline", {
  title: "A file's base version",
  categories: ["Files"],
  tags: ["files.read.content"],
  access: "read",
  input: s.strict({ uri: Uri }),
  output: s.object({ text: s.optional(s.string()) }),
});
/** The actions fragments offer on `uris` together. */
export const FileActionsFor = command("actions-for", {
  title: "Actions on files",
  categories: ["Files"],
  tags: ["files.read.info"],
  access: "read",
  input: s.strict({ uris: InfoUris }),
  output: s.object({ actions: s.array(ActionSchema) }),
});
