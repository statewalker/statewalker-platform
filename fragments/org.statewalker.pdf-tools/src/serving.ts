// How a Worker is given the files of one call, and gives back what it makes, piece by piece. A library
// entry (`@statewalker/fragment.pdf-tools/tools-worker`).

import { type RangeFile, type Told, working } from "@statewalker/fragment.ocr/ranges-worker";
import type { JobOf, PieceOf, RefusalOf } from "./lend.js";
import { RefusedBy } from "./refused.js";

export { RefusedBy };

/** The most bytes of one call between a host's parts, which carry 32 MB at most. */
const PIECE = 8 * 1024 * 1024;

export type HeadOf<Piece extends PieceOf, Reason extends string> =
  | { refused: RefusalOf<Reason> }
  | { count: number }
  | Piece;

/** Has `work` make files of those of the call; what it answers is told when it made none. */
export function serving<Piece extends PieceOf>(
  { sizes }: JobOf<unknown, unknown>,
  size: number,
  get: RangeFile["get"],
  told: Told,
  work: (
    read: (file: number) => Promise<Uint8Array>,
    give: (made: Omit<Piece, "last"> & { bytes: Uint8Array }) => Promise<void>,
  ) => Promise<number>,
): Promise<void> {
  return working(size, get, told, async (file, send) => {
    const say = (head: HeadOf<PieceOf, string>, body?: Uint8Array) => send(head, body);
    const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0));
    /** The storage failed, which the host knows: no file is to blame. */
    let lost: unknown;
    const read = async (i: number) => {
      const start = starts[i] ?? 0;
      try {
        return await file.get(start, start + (sizes[i] ?? 0));
      } catch (e) {
        lost = e;
        throw e;
      }
    };
    let any = false;
    try {
      const count = await work(read, async ({ bytes, ...made }) => {
        any = true;
        for (let at = 0; at < bytes.length; at += PIECE)
          await say({ ...made, last: at + PIECE >= bytes.length }, bytes.slice(at, at + PIECE));
      });
      if (!any) await say({ count });
    } catch (e) {
      if (lost || !(e instanceof RefusedBy)) throw e;
      const { reason, data, file } = e;
      await say({ refused: { reason, data, ...(file === undefined ? {} : { file }) } });
    }
  });
}
