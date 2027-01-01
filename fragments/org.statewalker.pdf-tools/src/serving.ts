// How a Worker is given the files of one call, and gives back what it makes, piece by piece.

import { type RangeFile, type Told, working } from "@statewalker/fragment.ocr/ranges-worker";
import { type Head, type Job, Refused } from "./job.js";
import { PIECE } from "./limits.js";
import type { Made } from "./work.js";

export function serving(
  { sizes, task }: Job,
  size: number,
  get: RangeFile["get"],
  told: Told,
  work: (
    read: (file: number) => Promise<Uint8Array>,
    give: (made: Made) => Promise<void>,
  ) => Promise<number>,
): Promise<void> {
  return working(size, get, told, async (file, send) => {
    const say = (head: Head, body?: Uint8Array) => send(head, body);
    const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((a, b) => a + b, 0));
    /** The storage failed, which the host knows: no PDF is to blame. */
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
    try {
      const count = await work(read, async ({ bytes, ...made }) => {
        for (let at = 0; at < bytes.length; at += PIECE)
          await say({ ...made, last: at + PIECE >= bytes.length }, bytes.slice(at, at + PIECE));
      });
      if (task.do === "count") await say({ count });
    } catch (e) {
      if (lost || !(e instanceof Refused)) throw e;
      const { reason, data, file } = e;
      await say({ refused: { reason, data, ...(file === undefined ? {} : { file }) } });
    }
  });
}
