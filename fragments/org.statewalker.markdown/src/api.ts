// The markdown fragment's public contract, in the amended fragment declaration API (ADR
// fragment-declaration-api, amendment of 2026-12-21; statewalker/statewalker-root#1021): its id,
// its commands with their title, input and output (core.sdk's schema builders, plain JSON
// Schema as they are), its adapters and its views. Every key is built by `declare(ID)`. It imports
// only core.sdk's declaration and schema API, so a build can evaluate it into `api.json`.

import { type Rendition, viewToken } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.markdown";
const { command, adapter } = declare(ID);

/** The page component of the Markdown editor (client.ts): CodeMirror beside a live preview, in
 * one of three layouts the person picks (kept by the page). `text` is bound to the view object's
 * draft field; Mod-S runs `save`; the labels are the interface language's (props are strings). */
export const MARKDOWN_EDITOR = "MarkdownEditor";

export interface MarkdownEditorProps {
  text: string;
  uri: string;
  /** Another value once the file's base version may have moved. */
  base?: string;
  editLabel: string;
  splitLabel: string;
  previewLabel: string;
  /** "run": the text's live cells run in the preview at once; else once the reader says so. */
  cells?: string;
  /** "yes": the slot `PAGE_SLOT` shows the page its project makes of the note, in place of the
   * preview, and breakpoints can be set beside its lines. */
  page?: string;
  /** The editor that shows the same file as rich text, where there is one. */
  rich?: string;
  /** "yes" when Markdown files open in this editor. */
  first?: string;
}

/** The slot of the editor that holds the page a build makes of its note. */
export const PAGE_SLOT = "note.page";

/** The client half's component of a note shown to read inside another view, or of its section. */
export const MARKDOWN_NOTE = "MarkdownNote";

export interface MarkdownNoteProps {
  title: string;
  text: string;
  uri: string;
}

export interface Heading {
  level: number;
  text: string;
}

export interface Outline {
  headings(): Promise<Heading[]>;
}

/** The notes opened most recently in this workspace (kept by the markdown instance), as its
 * caller may read them: the only gateway to the server part, which is checked against it
 * (`ServerOf<RecentNotes>`, src/server.ts). */
export interface RecentNotes {
  /** The notes opened last that the caller may read. */
  list(): Promise<string[]>;
  /** Puts `uri` first in the list; the list. */
  opened(uri: string): Promise<string[]>;
}

export const Outline = adapter<Outline>("outline");
export const RecentNotes = adapter<RecentNotes>("recent");

/** resource+html://… : the note as an HTML article. */
export const Html = viewToken<Rendition>("html");

const Uri = s.string({ description: "The note's URI (resource://…)" });
const HeadingShape = {
  level: s.integer({ minimum: 1, maximum: 6 }),
  text: s.string(),
};
const HeadingSchema = s.object(HeadingShape);

/** A note's headings, for clients: what the client half's `Outline` runs (client.ts). */
export const OutlineOf = command("outline", {
  title: "Outline",
  categories: ["Notes"],
  tags: ["notes.read"],
  access: "read",
  input: { uri: Uri },
  output: s.array(HeadingSchema),
});

/** The notes opened last that the caller may read: the markdown instance keeps the list for the
 * workspace and checks it for the caller (`access/check`) before answering. */
export const RecentOf = command("recent", {
  title: "Recent notes",
  description: "Lists the notes opened last.",
  categories: ["Notes"],
  tags: ["notes.read"],
  keywords: ["recent", "history", "documents"],
  access: "read",
  expose: ["agent"],
  input: {},
  output: s.array(s.string({ description: "A note's URI" })),
});

/** For agents and the JSON API; the editor saves through its own view object. */
export const SaveMarkdown = command("save", {
  title: "Save",
  categories: ["Notes"],
  tags: ["notes.write"],
  input: {
    uri: Uri,
    text: s.string({ description: "The note's new Markdown text" }),
  },
  output: s.object({
    outline: s.array(
      s.object({
        ...HeadingShape,
        label: s.string({ description: "The heading, indented by its level" }),
      }),
    ),
    status: s.string({ description: "What was saved, in the interface language" }),
  }),
});
