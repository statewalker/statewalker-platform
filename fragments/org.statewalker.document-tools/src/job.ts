// What the Worker is asked to make, and what it answers.

import type { JobOf, RefusalOf } from "@statewalker/fragment.pdf-tools/tools";
import type { Limits } from "./limits.js";

export const PAPERS = ["a4", "letter"] as const;
export type Paper = (typeof PAPERS)[number];

/** The first file is the text, as Markdown; the others are pictures. */
export interface Task {
  /** What the document is called when no heading says it. */
  title: string;
  paper: Paper;
  /** What is over a table of contents, when there is to be one. */
  contents?: string;
  /** Each heading of the first level begins a new page. */
  chapters: boolean;
  /** How the text names the pictures, in the order of their files. */
  pictures: string[];
}

/** Why the Worker made nothing. */
export type Reason = "too-large" | "busy" | "not-on-this-host";
export type Refusal = RefusalOf<Reason>;
export type Job = JobOf<Task, Limits>;

/** What comes with the bytes of the PDF, piece by piece. */
export interface Piece {
  last: boolean;
  pages: number;
  /** What could not be written as asked. */
  left: string[];
}
