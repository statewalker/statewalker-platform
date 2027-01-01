// What the Worker is asked to do with the PDFs it is given, and what it answers. Its files come as
// one, each after the other (joined.ts), so it is told their sizes.

import type { Limits } from "./limits.js";

/** The turns of a page, in degrees to the right. */
export const TURNS = [90, 180, 270] as const;

/** How small a PDF is made. */
export const LEVELS = ["small", "medium", "high"] as const;
export type Level = (typeof LEVELS)[number];
/** The pages that pictures go on: each of its picture's size, or of a paper's. */
export const PAPERS = ["a4", "letter", "picture"] as const;
export type Paper = (typeof PAPERS)[number];
/** What pages are drawn as. */
export const PICTURES = ["png", "jpeg"] as const;
export type Picture = (typeof PICTURES)[number];

export type Task =
  | { do: "count" }
  /** `names`: how the bookmark of each file is called. */
  | { do: "merge"; names: string[] }
  /** Each so many pages, or each range, a file. */
  | { do: "split"; every?: number; ranges?: string }
  /** The pages to keep, in their new order; those to leave out; those to turn, all when absent. */
  | { do: "arrange"; pages?: string; remove?: string; turn?: number; turned?: string }
  | { do: "compress"; level: Level }
  /** The files are pictures. */
  | { do: "bind"; paper: Paper }
  | { do: "draw"; pages?: string; dots: number; format: Picture }
  /** `password` opens the new file, `owner` (the same when empty) lifts its limits too. */
  | { do: "lock"; password: string; owner: string; print: boolean; copy: boolean }
  | { do: "unlock"; password: string };
/** What PDFium does, in a Worker of its own. */
export const BY_PDFIUM: readonly Task["do"][] = ["draw", "lock", "unlock"];

export interface Job {
  sizes: number[];
  task: Task;
  limits: Limits;
}

/** Why the Worker made nothing. */
export type Reason =
  | "protected"
  | "damaged"
  | "bad-picture"
  | "too-large"
  | "no-page"
  | "bad-pages"
  | "nothing-left"
  /** It is as small as it gets. */
  | "no-gain"
  | "wrong-password"
  | "not-protected"
  /** The password opens it, but does not lift its limits. */
  | "limited"
  /** Its storage, or the host, gave up. */
  | "busy"
  | "not-on-this-host";
export interface Refusal {
  reason: Reason;
  /** Which of the files it was. */
  file?: number;
  data?: Record<string, string | number>;
}

/** What comes with the bytes of a file made, piece by piece. */
export interface Piece {
  /** Which file it is, from 0, and its pages as they are written; the last piece says so. */
  part: number;
  pages: string;
  count: number;
  last: boolean;
}
export type Head = { refused: Refusal } | { count: number } | Piece;

/** A task that can't be done, said by the Worker. */
export class Refused extends Error {
  /** Which of the files it was. */
  file?: number;
  constructor(
    readonly reason: Reason,
    readonly data: Record<string, string | number> = {},
  ) {
    super(reason);
  }
}
