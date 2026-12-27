// The Worker that read a PDF, kept for the next: most of the time a small PDF takes is its Worker's
// start. Only where the host can end a Worker (CellB): it is ended after a while of rest, after
// some files, since PDF.js leaves memory taken, and before a file of another app runtime.

import type { ServerContext } from "@statewalker/core.sdk";

type Loader = NonNullable<ServerContext["loader"]>;
/** A loaded Worker as its host gives it; `dispose` (CellB) ends it at once, whatever it does. */
export type Loaded = ReturnType<Loader["get"]> & {
  dispose?(): void;
  [Symbol.dispose]?(): void;
};

/** How many files one Worker reads, how many bytes in all, and how long it rests before its end. */
export const KEPT = { files: 50, bytes: 64 * 1024 * 1024, rest: 3000 };

interface Kept {
  worker: Loaded;
  loader: Loader;
  owner: string;
  files: number;
  bytes: number;
  timer?: ReturnType<typeof setTimeout>;
}
let kept: Kept | undefined;

export function end(worker: Loaded) {
  if (worker.dispose) worker.dispose();
  else worker[Symbol.dispose]?.();
}

/** The Worker that rests, when it is `owner`'s; one of another is ended. */
export function takeKept(loader: Loader, owner: string): Kept | undefined {
  const its = kept;
  if (!its) return undefined;
  kept = undefined;
  clearTimeout(its.timer);
  if (its.loader === loader && its.owner === owner) return its;
  end(its.worker);
  return undefined;
}

/** Keeps a Worker that read a file of `size` well, or ends it when it has done enough. */
export function keep(its: Kept, size: number) {
  its.files++;
  its.bytes += size;
  if (!its.worker.dispose || its.files >= KEPT.files || its.bytes >= KEPT.bytes)
    return end(its.worker);
  // of a caller whose turn was over before it was done
  if (kept) clearTimeout(kept.timer);
  kept = its;
  its.timer = setTimeout(() => {
    if (kept !== its) return;
    kept = undefined;
    end(its.worker);
  }, KEPT.rest);
}
