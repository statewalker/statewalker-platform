// The PDFs, and pictures, of one call, and what is made of them.

import type { Ctx } from "@statewalker/core.sdk";
import type { Piece, Refusal, Task } from "./job.js";
import { type Chosen, filesAt, Refusing, runWith } from "./lend.js";
import { LIMITS, type Limits } from "./limits.js";
import { PdfWork } from "./tokens.js";

export { answer, folderFor, known, Refusing, withFreeName } from "./lend.js";
export type Pdf = Chosen;

/** The PDFs, or pictures, at `uris`, which the caller may read. */
export const pdfsAt = (ctx: Ctx, uris: readonly string[]): Promise<Pdf[]> =>
  filesAt(ctx, uris, /\.(pdf|png|jpe?g)$/i);

/** Does `task` with the files; for each file made `place` finds the address at which it is written.
 * When it fails, what was written of it is taken away again. Answers the pages of the first. */
export const run = (
  ctx: Pick<Ctx, "workspace">,
  pdfs: readonly Pdf[],
  task: Task,
  place?: (piece: Piece, write: (uri: string) => Promise<void>, size: number) => Promise<unknown>,
  limits: Limits = LIMITS,
): Promise<number> =>
  runWith(
    ctx,
    ctx.workspace.requireFor(PdfWork, undefined),
    pdfs,
    task,
    limits,
    (refusal) => refusing(refusal, pdfs, limits),
    place,
  );

const tooLarge = ({ size, pages, parts }: Limits) =>
  new Refusing("too-large", { megabytes: size / 1024 ** 2, pages, files: parts });

/** Those that say which file it was. */
const NAMED = new Set<Refusal["reason"]>([
  "protected",
  "damaged",
  "bad-picture",
  "not-protected",
  "limited",
  "still-there",
  "nothing-found",
  "no-fields",
]);

function refusing({ reason, file, data }: Refusal, pdfs: readonly Pdf[], limits: Limits) {
  if (reason === "too-large") return tooLarge(limits);
  if (NAMED.has(reason))
    return new Refusing(reason, { file: pdfs[file ?? 0]?.name ?? "", ...data });
  return new Refusing(reason, data ?? {});
}
