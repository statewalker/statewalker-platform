// The text recognition fragment's public contract, shared by its halves and by the fragments whose
// files may hold pictures of text (org.statewalker.pdf).

import { declare } from "@statewalker/core.sdk";

export const ID = "org.statewalker.ocr";
const { adapter } = declare(ID);

/** Whether the text of pictures and scanned pages is recognized. */
export const RECOGNIZE = "recognize";

/** The pictures read by themselves. */
export const PICTURES = ["image/png", "image/jpeg"] as const;

/** A page's paragraphs, in reading order; a picture is one page. */
export type RecognizedPage = [page: number, paragraphs: string[]];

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
}
export const TextRecognition = adapter<TextRecognitionApi>("recognition");
