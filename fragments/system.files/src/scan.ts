// A scan of a storage by size and modification time (statewalker-root#857): what reports changes
// from outside where the host has no watcher. The first scan is the baseline; each later one
// answers the paths added, removed or changed since the one before.

import type { FilesApi } from "@statewalker/webrun-files";
import { inTrash } from "./trash-paths.js";

/** How many entries a scan reads at most: a bigger storage is watched in its first ones. */
export const SCAN_LIMIT = 20_000;

export type Snapshot = Map<string, string>;

/** Every entry's path -> "<kind>:<size>:<mtime>". */
export async function snapshot(files: FilesApi): Promise<Snapshot> {
  const out: Snapshot = new Map();
  for await (const e of files.list("/", { recursive: true })) {
    if (inTrash(e.path)) continue;
    const { size, lastModified } = e as { size?: number; lastModified?: number };
    out.set(e.path, `${e.kind}:${size ?? ""}:${lastModified ?? ""}`);
    if (out.size >= SCAN_LIMIT) break;
  }
  return out;
}

/** The paths that differ between two snapshots. */
export function diff(before: Snapshot, after: Snapshot): string[] {
  const changed: string[] = [];
  for (const [path, stamp] of after) if (before.get(path) !== stamp) changed.push(path);
  for (const path of before.keys()) if (!after.has(path)) changed.push(path);
  return changed;
}

/** A storage scanned again and again: `next()` answers what changed since the last call. */
export function scanner(files: FilesApi) {
  let last: Snapshot | undefined;
  return {
    async next(): Promise<string[]> {
      const now = await snapshot(files);
      const changed = last ? diff(last, now) : [];
      last = now;
      return changed;
    },
  };
}
