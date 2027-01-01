// How much one call may take. A PDF is worked on whole, in memory, by a Worker of its own.

import { MAX_FILES } from "./api.js";

const MB = 1024 * 1024;

/** The most of one call: files, their bytes together, the pages and the files of its result, the
 * bytes of its result; milliseconds, and more of them for each MB, up to `longest`. A test lowers
 * them. */
export const LIMITS = {
  files: MAX_FILES,
  size: 100 * MB,
  pages: 10_000,
  parts: 500,
  made: 300 * MB,
  time: 30_000,
  perMB: 500,
  longest: 120_000,
};
export type Limits = typeof LIMITS;

/** The most one stream of a PDF's own tables unpacks to, and all of them: a small file can name a
 * very large one. */
export const UNPACKED = { one: 64 * MB, all: 192 * MB };

/** The most pixels of a picture that is read or drawn: in memory each takes eight bytes and more. */
export const PIXELS = 30_000_000;

/** The most bytes of one call between a host's parts, which carry 32 MB at most. */
export const PIECE = 8 * MB;
