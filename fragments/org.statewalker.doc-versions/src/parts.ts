// A document's parts as versions compare them: each by its git blob id and size.

import { sha1 } from "@statewalker/vcs-utils/hash/sha1";
import type { PartChange, PartInfo, Parts } from "./api.js";
import type { Stored } from "./halves.js";

/** The git blob id of some bytes (`blob <size>\0…`, SHA-1: WebCrypto's where there is one,
 * else vcs-utils' own, as on a page that is no secure context). */
export async function blobId(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const hash = await sha1(all);
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Each part's blob id and size, by path. */
export async function storedOf(parts: Parts): Promise<Map<string, Stored>> {
  const out = new Map<string, Stored>();
  for (const [path, bytes] of Object.entries(parts))
    out.set(path, { id: await blobId(bytes), size: bytes.length });
  return out;
}

/** How two sets of parts differ, by path. */
export function compareParts(
  older: Map<string, Pick<PartInfo, "id" | "size">>,
  newer: Map<string, Pick<PartInfo, "id" | "size">>,
): PartChange[] {
  const out: PartChange[] = [];
  for (const [path, a] of older) {
    const b = newer.get(path);
    if (!b) out.push({ path, change: "removed", before: a.size });
    else if (b.id !== a.id) out.push({ path, change: "modified", before: a.size, after: b.size });
  }
  for (const [path, b] of newer)
    if (!older.has(path)) out.push({ path, change: "added", after: b.size });
  return out.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
}
