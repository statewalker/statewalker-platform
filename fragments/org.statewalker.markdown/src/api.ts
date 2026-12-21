// The markdown fragment's public contract, in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1010): its id, its commands with their
// title, input and output (Valibot, plain JSON Schema at run time), its adapters and its views.
// It imports only the kernel's declaration API and the schema library.

import { adapterToken, commandToken, type Rendition, viewToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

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

/** The notes opened most recently in this workspace (kept by the markdown instance), as its
 * caller may read them. */
export interface RecentNotes {
  list(): Promise<string[]>;
  opened(uri: string): Promise<string[]>;
}

export const Outline = adapterToken<Outline>(`${ID}/outline`);
export const RecentNotes = adapterToken<RecentNotes>(`${ID}/recent`);

/** resource+html://… : the note as an HTML article. */
export const Html = viewToken<Rendition>("html");

const Uri = v.pipe(v.string(), v.description("The note's URI (resource://…)"));
const HeadingSchema = v.object({
  level: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(6)),
  text: v.string(),
});

/** A note's headings, for clients: what the client half's `Outline` runs (client.ts). */
export const OutlineOf = commandToken(`${ID}/outline`, {
  title: "Outline",
  access: "read",
  input: json(v.strictObject({ uri: Uri })),
  output: json(v.array(HeadingSchema)),
});

/** The notes opened last that the caller may read: the markdown instance keeps the list for the
 * workspace and checks it for the caller (`access/check`) before answering. */
export const RecentOf = commandToken(`${ID}/recent`, {
  title: "Recent notes",
  access: "read",
  expose: ["agent"],
  input: json(v.strictObject({})),
  output: json(v.array(v.pipe(v.string(), v.description("A note's URI")))),
});

/** For agents and the JSON API; the editor saves through its own view object. */
export const SaveMarkdown = commandToken(`${ID}/save`, {
  title: "Save",
  input: json(
    v.strictObject({
      uri: Uri,
      text: v.pipe(v.string(), v.description("The note's new Markdown text")),
    }),
  ),
  output: json(
    v.object({
      outline: v.array(
        v.object({
          ...HeadingSchema.entries,
          label: v.pipe(v.string(), v.description("The heading, indented by its level")),
        }),
      ),
      status: v.pipe(v.string(), v.description("What was saved, in the interface language")),
    }),
  ),
});
