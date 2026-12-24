// The parts of a ZIP archive (an Office document), read one at a time from bytes nobody vouches for.
// What an archive says of itself is not believed: a part's size is what it really unpacks to, and a
// part named many times counts each time it is asked for, there or not. Packed bytes can also be made
// slow to unpack while giving nothing, so the reading as a whole has a time.

import { Inflate, strFromU8 } from "fflate";

/** The most read from one document: bytes, packed or unpacked, parts, and milliseconds, which only a
 * file made to be slow needs (a host whose clock stands still during a computation has a limit of
 * its own on it). A test lowers them. */
export interface Limits {
  size: number;
  parts: number;
  time: number;
  /** The most one part unpacks to; as much as the whole when absent. */
  part?: number;
}
export const LIMITS: Limits = { size: 32 * 1024 * 1024, parts: 10_000, time: 2000 };
export class TooLarge extends Error {}

/** What asking for a part costs at least, in bytes. */
const ASKED = 1024;

/** The packed bytes given to the inflater at once: they unpack to 1032 times as many at most. */
const STEP = 8192;

interface Entry {
  method: number;
  packed: number;
  at: number;
}

export interface Archive {
  names: string[];
  /** The names as the directory lists them: one named twice is there twice. */
  listed: string[];
  /** A part's bytes; undefined when there is none. */
  read(name: string): Uint8Array | undefined;
  /** Refuses to go on once the document's time is up: called all along the reading of its parts.
   * `made` is the length of text a reader makes that is in no part: it counts as read. */
  tick(made?: number): void;
}

/** A part's name: UTF-8, or Latin-1 where it is no UTF-8. */
function nameOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return strFromU8(bytes, true);
  }
}

/** The archive in `bytes`; undefined when they are none. */
export function openArchive(bytes: Uint8Array, limits = LIMITS): Archive | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the end record is last, before a comment of at most 64 KB
  let end = bytes.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < first) return undefined;
  const until = performance.now() + limits.time;
  const count = view.getUint16(end + 10, true);
  if (count > limits.parts) throw new TooLarge();
  const entries = new Map<string, Entry>();
  const listed: string[] = [];
  let at = view.getUint32(end + 16, true);
  let all = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return undefined;
    const start = at + 46;
    const length = view.getUint16(at + 28, true);
    const name = nameOf(bytes.subarray(start, start + length));
    listed.push(name);
    entries.set(name, {
      method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true),
      at: view.getUint32(at + 42, true),
    });
    all += view.getUint32(at + 20, true);
    at = start + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  // parts that share their packed bytes: a small file made to be a large document
  if (all > bytes.length) throw new TooLarge();
  let left = limits.size;
  const spend = (size: number) => {
    left -= size;
    if (left < 0 || performance.now() > until) throw new TooLarge();
  };
  return {
    names: [...entries.keys()].sort(),
    listed,
    tick: (made = 0) => spend(made),
    read(name) {
      spend(ASKED + name.length);
      const entry = entries.get(name);
      if (!entry) return undefined;
      const { method, packed, at } = entry;
      if (at + 30 > bytes.length || view.getUint32(at, true) !== 0x04034b50)
        throw new Error(`The part ${name} is damaged`);
      const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
      const data = bytes.subarray(start, start + packed);
      spend(data.length);
      if (method === 0) return data;
      if (method !== 8) throw new Error(`The part ${name} is packed in an unknown way`);
      const chunks: Uint8Array[] = [];
      let size = 0;
      const inflate = new Inflate((chunk) => {
        spend(chunk.length);
        size += chunk.length;
        if (size > (limits.part ?? limits.size)) throw new TooLarge();
        chunks.push(chunk);
      });
      for (let i = 0; i < data.length; i += STEP) {
        spend(0);
        inflate.push(data.subarray(i, i + STEP), i + STEP >= data.length);
      }
      const whole = new Uint8Array(size);
      let to = 0;
      for (const chunk of chunks) {
        whole.set(chunk, to);
        to += chunk.length;
      }
      return whole;
    },
  };
}
