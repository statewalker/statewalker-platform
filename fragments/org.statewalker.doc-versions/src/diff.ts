// One part's change as unified diff text (statewalker/statewalker-root#863), by webrun-vcs'
// DiffFormatter, as `git diff` writes it. An office suite writes its XML on one line, so an XML
// part is diffed with a line break before each tag (only for the diff: the part keeps its bytes),
// which makes a changed paragraph one changed line. A binary part, or a very large
// one, is "Binary files differ".

import { ChangeType, type DiffEntry, DiffFormatter } from "@statewalker/vcs-commands";
import type { Blobs } from "@statewalker/vcs-core";
import { FileMode } from "@statewalker/vcs-core";
import { sha1 } from "@statewalker/vcs-utils/hash/sha1";

const enc = new TextEncoder();
const dec = new TextDecoder();

const XML = /\.(xml|rels|xhtml|svg)$/i;

/** An XML part with a line break before each tag; other parts as they are. */
export function forDiff(path: string, bytes: Uint8Array): Uint8Array {
  if (!XML.test(path) || bytes.length > MAX_DIFF) return bytes;
  const text = dec.decode(bytes);
  if (text.includes("\0")) return bytes;
  return enc.encode(`${text.replace(/>\s*</g, ">\n<").trimEnd()}\n`);
}

/** The git blob id of some bytes (`blob <size>\0…`, SHA-1: WebCrypto's where there is one,
 * else vcs-utils' own, as on a page that is no secure context). */
export async function blobId(bytes: Uint8Array): Promise<string> {
  const head = enc.encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const hash = await sha1(all);
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The largest part whose change is written out, in bytes: beyond it the two "differ", as binary
 * parts do. A comparison takes ever longer with the lines that differ. */
export const MAX_DIFF = 1024 * 1024;
/** And the most lines it has, as many short ones take longest. */
export const MAX_LINES = 40_000;

/** Whether some bytes have more than MAX_LINES lines. */
function manyLines(bytes: Uint8Array | undefined): boolean {
  let lines = 0;
  for (let at = bytes?.indexOf(10) ?? -1; at >= 0; at = bytes?.indexOf(10, at + 1) ?? -1)
    if (++lines > MAX_LINES) return true;
  return false;
}

const ZERO = "0".repeat(40);

/** `path`'s change from `older` to `newer` (undefined: absent there) as unified diff text. */
export async function partDiff(
  blobs: Blobs,
  path: string,
  older: Uint8Array | undefined,
  newer: Uint8Array | undefined,
): Promise<string> {
  if (!older && !newer) return "";
  const a = older ? forDiff(path, older) : undefined;
  const b = newer ? forDiff(path, newer) : undefined;
  const entry: DiffEntry = {
    changeType: !a ? ChangeType.ADD : !b ? ChangeType.DELETE : ChangeType.MODIFY,
    ...(a ? { oldPath: path, oldId: await blobId(a), oldMode: FileMode.REGULAR_FILE } : {}),
    ...(b ? { newPath: path, newId: await blobId(b), newMode: FileMode.REGULAR_FILE } : {}),
    ...(a ? {} : { oldId: ZERO }),
    ...(b ? {} : { newId: ZERO }),
    readOld: async () => a ?? new Uint8Array(),
    readNew: async () => b ?? new Uint8Array(),
  };
  const bigFileThreshold = manyLines(a) || manyLines(b) ? 1 : MAX_DIFF;
  return new DiffFormatter(blobs, { bigFileThreshold }).formatAll([entry]);
}
