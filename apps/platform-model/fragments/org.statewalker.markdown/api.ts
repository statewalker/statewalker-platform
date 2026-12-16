// The markdown fragment's public contract: types and tokens only.

import { adapterToken, commandToken, type Rendition, viewToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.markdown";

/** The page component of the Markdown editor (client.ts): CodeMirror beside a live preview, in
 * one of three layouts the person picks (kept by the page). `text` is bound to the view object's
 * draft field; Mod-S runs `save`; the labels are the interface language's (props are strings). */
export const MARKDOWN_EDITOR = "MarkdownEditor";

export interface MarkdownEditorProps {
  text: string;
  uri: string;
  editLabel: string;
  splitLabel: string;
  previewLabel: string;
}

export interface Heading {
  level: number;
  text: string;
}

export interface Outline {
  headings(): Promise<Heading[]>;
}

/** The notes opened most recently in this workspace (kept by the markdown instance). */
export interface RecentNotes {
  list(): Promise<string[]>;
  opened(uri: string): Promise<string[]>;
}

export const Outline = adapterToken<Outline>(`${ID}/outline`);
export const RecentNotes = adapterToken<RecentNotes>(`${ID}/recent`);

/** resource+html://… : the note as an HTML article. */
export const Html = viewToken<Rendition>("html");

/** A note's headings, for clients: what the client half's `Outline` runs (client.ts). */
export const OutlineOf = commandToken<{ uri: string }, Heading[]>(`${ID}/outline`, {
  access: "read",
});

/** The notes opened last that the caller may read: the markdown instance keeps the list for the
 * workspace and checks it for the caller (`access/check`) before answering. */
export const RecentOf = commandToken<Record<string, never>, string[]>(`${ID}/recent`, {
  access: "read",
  expose: ["agent"],
});

/** For agents and the JSON API; the editor saves through its own view object. */
export const SaveMarkdown = commandToken<
  { uri: string; text: string },
  { outline: { label: string }[]; status: string }
>(`${ID}/save`);
