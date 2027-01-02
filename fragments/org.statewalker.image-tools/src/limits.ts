// How much one call may take. Each picture is worked on whole, in memory, by a Worker of its own.

const MB = 1024 * 1024;

/** The most of one picture, and of the mark over it: their bytes; milliseconds, and more of them for
 * each MB, up to `longest`. */
export const LIMITS = {
  files: 2,
  size: 60 * MB,
  time: 30_000,
  perMB: 1000,
  longest: 90_000,
  /** The most pixels of a picture: in memory each takes four bytes, several times over. */
  pixels: 40_000_000,
};
export type Limits = typeof LIMITS;

/** The most pictures of one call. */
export const MAX_PICTURES = 200;
/** The most pixels on a side: WebP has no more, and no larger one is made. */
export const SIDE = { jpeg: 65_500, png: 65_500, webp: 16_383 };
