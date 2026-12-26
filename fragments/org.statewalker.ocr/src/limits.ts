// How much the Workers that take pictures out of a file (extractor.ts) and recognize the text of one
// (worker.ts) may take, and what they are asked and answer.

/** Bytes of a file (a host's calls between its parts carry 32 MB); pixels of a picture as it is
 * decoded, and as it is recognized (a larger one is made smaller: 300 dpi are enough); pages of a
 * file, and of those that gave no answer the most that are tried; the least width and height of a
 * picture that may hold text; pictures recognized at once, each by a lane (no host says how many processors it has); then
 * milliseconds: after `share` a call starts no other page, after `time` no other picture of a page, and a Worker is ended when it gives
 * nothing for `time`. */
export const LIMITS = {
  size: 30 * 1024 * 1024,
  pixels: 40_000_000,
  recognized: 12_000_000,
  pages: 1000,
  bad: 5,
  smallest: 40,
  lanes: 3,
  share: 30_000,
  time: 60_000,
};
export type Limits = typeof LIMITS;

/** What the extractor is asked, in the header `x-ask`; the body is the file. It answers a stream of
 * frames (frames.ts), and takes the next picture out when the one before was taken from it. */
export interface Extract {
  kind: "picture" | "pdf";
  pages: number[];
}
/** A frame's head: a gray picture, its pixels following; or `end`, a page has no more of them. */
export type Head = { page: number; width: number; height: number } | { page: number; end: true };

/** What the recognizer is asked, in `x-ask`; the body holds the gray pixels, then the models. */
export interface Ask {
  width: number;
  height: number;
  /** The languages to try, each with its model's size. */
  languages: [language: string, size: number][];
}
/** The picture's text, in the language that Tesseract is surest of; that one is named when there is
 * text enough to tell. */
export interface Answer {
  language?: string;
  paragraphs: string[];
}
