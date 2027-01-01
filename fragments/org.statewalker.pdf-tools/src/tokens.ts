// The fragment's gateway to its own server part.

import { declare } from "@statewalker/core.sdk";
import type { LentFile } from "@statewalker/fragment.ocr/ranges";
import { ID } from "./api.js";
import type { Job, Refusal } from "./job.js";

const { adapter } = declare(ID);

export interface PdfWorkApi {
  /** Does a task with the files lent; what it makes comes back piece by piece, under the token they are lent by. */
  run(file: LentFile, job: Job): Promise<{ count: number } | { refused: Refusal }>;
}
export const PdfWork = adapter<PdfWorkApi>("work");

/** What the server part asks of the runtime half: to take a piece of a file made. */
export const TAKE = "take";
/** What the runtime half says when it could not write one. */
export const NOT_WRITTEN = "A file that was made could not be written";
