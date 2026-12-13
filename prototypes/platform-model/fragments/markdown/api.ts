// The markdown fragment's public contract: types and tokens only.

import { adapterToken, commandToken, type Rendition, viewToken } from "../../src/model/tokens.ts";

export const MARKDOWN = "org.example.markdown";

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

export const Outline = adapterToken<Outline>("markdown/outline");
export const RecentNotes = adapterToken<RecentNotes>("markdown/recent");

/** resource+html://… : the note as an HTML article. */
export const Html = viewToken<Rendition>("html");

/** For agents and the JSON API; the editor saves through its own view object. */
export const SaveMarkdown = commandToken<
  { uri: string; text: string },
  { outline: { label: string }[]; status: string }
>("markdown/save");
