// How much the Worker that recognizes text (worker.ts) may take, and what it is asked and answers.

/** Bytes of a file (a host's calls between its parts carry 32 MB), pixels of a picture (decoded, a
 * gray one takes as many bytes), pages of a file; then milliseconds: after `share` a call starts no
 * other page, and its Worker is ended after `time`. */
export const LIMITS = {
  size: 30 * 1024 * 1024,
  pixels: 40_000_000,
  pages: 1000,
  share: 10_000,
  time: 60_000,
};
export type Limits = typeof LIMITS;

/** What the Worker is asked, in the header `x-ask`; the body holds the file, then the models. */
export interface Ask {
  kind: "picture" | "pdf";
  size: number;
  /** The languages to try, each with its model's size; one once the file's language is known. */
  languages: [language: string, size: number][];
  pages: number[];
  share: number;
}

/** The pages it came to, in the order asked, and the language that read them best. */
export interface Answer {
  language?: string;
  pages: [page: number, paragraphs: string[]][];
}
