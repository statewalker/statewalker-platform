// The text recognition fragment's public contract, shared by its halves and by the fragments whose
// files may hold pictures of text (org.statewalker.pdf).

import { declare } from "@statewalker/core.sdk";
import { LIMITS } from "./limits.js";
import type { PlacedLine } from "./places.js";

/** The most pages of one file that are recognized. */
export const RECOGNIZED_PAGES: number = LIMITS.pages;

export type { PlacedLine } from "./places.js";

export const ID = "org.statewalker.ocr";
const { adapter } = declare(ID);

/** Whether the text of pictures and scanned pages is recognized. */
export const RECOGNIZE = "recognize";

/** The pictures read by themselves. */
export const PICTURES = ["image/png", "image/jpeg"] as const;

/** A page's paragraphs, in reading order; a picture is one page. */
export type RecognizedPage = [page: number, paragraphs: string[]];

/** A page's lines, in reading order, where they stand: on a PDF's page in its own units, before it is
 * turned; on a picture, which is one page, as if it were one wide and one high. */
export type PlacedPage = [page: number, lines: PlacedLine[]];

/** A file to recognize the text of: it is read by ranges, as far as it takes. */
export interface PictureFile {
  uri: string;
  kind: "picture" | "pdf";
  /** A PDF's pages that hold no text of their own, from 1. */
  pages?: number[];
}

export interface TextRecognitionApi {
  /** The text in a file's pictures, when it was recognized before. Otherwise a job starts on it, or
   * goes on, and `pending` says so: once it is done, the file is read again by the chain of
   * org.statewalker.build. Undefined when nothing is recognized here: it is turned off, or the
   * application ships no languages, or the host can't run it. */
  read(file: PictureFile): Promise<{ pages: RecognizedPage[]; pending: boolean } | undefined>;
  /** Has the text of a file's pictures recognized with the places of its lines, for someone who
   * asked for just that: also where reading them by itself is turned off. Answers how many of its
   * pages wait; undefined as above. */
  prepare(file: PictureFile): Promise<{ waiting: number } | undefined>;
  /** The lines of those of the file's `pages` that are recognized, once `prepare` said that none
   * waits. Ask for a few pages at a time. */
  places(file: PictureFile): Promise<PlacedPage[]>;
}
export const TextRecognition = adapter<TextRecognitionApi>("recognition");
