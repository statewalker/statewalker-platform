// The markdown fragment's public contract: types and tokens only.

import type { A2uiMessage } from "../../src/a2ui/messages.ts";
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

export const SaveMarkdown = commandToken<{ uri: string; text: string }, A2uiMessage[]>(
  "markdown/save",
);
