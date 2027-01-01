// How much one call may take. A document is laid out whole, in memory, by a Worker of its own.

const MB = 1024 * 1024;

/** The most of one PDF: its text and its pictures; milliseconds, and more of them for each MB, up
 * to `longest`. */
export const LIMITS = {
  files: 1000,
  size: 48 * MB,
  time: 60_000,
  perMB: 1000,
  longest: 90_000,
  /** The most pixels of one picture: what is see-through of a PNG is unpacked. */
  pixels: 40_000_000,
  /** The most letters of its text: some 400 pages, which take 1 GB of memory to lay out. */
  letters: 700_000,
};
export type Limits = typeof LIMITS;

/** The most documents of one call. */
export const MAX_DOCUMENTS = 100;
