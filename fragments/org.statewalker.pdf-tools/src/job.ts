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
  | { do: "unlock"; password: string }
  /** Blacks out each of `words` (all, or the matches chosen by their numbers) and what stands in
   * `areas`. With `look` it only says where the words are. */
  | {
      do: "redact";
      words: string[];
      whole: boolean;
      areas: Area[];
      matches?: number[];
      look?: boolean;
    }
  /** Says which fields a form has. */
  | { do: "fields" }
  /** Writes answers by the names of their fields; `fixed`: they become a part of the pages. */
  | { do: "fill"; answers: Record<string, Answer>; fixed: boolean }
  /** Puts a picture, the second file, in `area`, or so many points wide in a corner of `page` (the
   * last when absent); or `strokes` drawn by hand. */
  | {
      do: "stamp";
      area?: Area;
      page?: number;
      corner: Corner;
      width: number;
      strokes?: Stroke[];
    };
/** What is given for a field: a text, one of its options, several, or whether it is checked. */
export type Answer = string | boolean | string[];
/** A field of a form. */
export interface Field {
  name: string;
  /** What a person is told it is. */
  label?: string;
  type: "text" | "check" | "choice" | "choices";
  value: Answer;
  options?: string[];
  /** Something else than one of the options may be given. */
  other?: boolean;
  /** A text of several lines. */
  lines?: boolean;
  /** So many letters at most. */
  most?: number;
  required?: boolean;
  /** It can't be changed. */
  fixed?: boolean;
  page?: number;
}
export const CORNERS = [
  "bottom-right",
  "bottom",
  "bottom-left",
  "right",
  "middle",
  "left",
  "top-right",
  "top",
  "top-left",
] as const;
export type Corner = (typeof CORNERS)[number];
/** A line drawn by hand on a page as it is shown: x and y of each point, one after the other, in
 * points from its upper left corner. */
export interface Stroke {
  page: number;
  points: number[];
}
/** A part of a page as it is shown, in points from its upper left corner. */
export interface Area {
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
}
/** A word found: its number among all, and the line it is in. */
export interface Match {
  number: number;
  page: number;
  /** Which of the words asked for. */
  word: number;
  text: string;
}
/** What is said of the words looked for. */
export interface Report {
  matches: Match[];
  /** How many there are on the pages: the list has an end. */
  found: number;
  /** In bookmarks, links, notes and what the document says of itself. */
  beside: number;
  /** Those of the words that are nowhere, by their places among those asked for. */
  missing: number[];
  /** Pages that are pictures, whose words are not seen, as they are written. */
  unread: string;
  /** Pages that became pictures, as they are written. */
  pictures: string;
}
/** What PDFium does, in a Worker of its own. */
export const BY_PDFIUM: readonly Task["do"][] = ["draw", "unlock", "redact"];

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
  /** A word, or what stood in an area, would still be in the file. */
  | "still-there"
  | "nothing-found"
  | "no-fields"
  | "no-field"
  | "read-only-field"
  | "bad-answer"
  /** No font here has all the letters. */
  | "no-letters"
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
  report?: Report;
  fields?: Field[];
  /** It had a digital signature, which a changed copy can't have. */
  signed?: boolean;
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
