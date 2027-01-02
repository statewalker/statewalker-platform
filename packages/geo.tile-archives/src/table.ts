// The tables of contents of a PMTiles file, and what such a file begins with.

import { readVarint } from "pmtiles";

/** Bytes of a file. */
export type Read = (offset: number, length: number) => Promise<Uint8Array>;

/** What a PMTiles file begins with. */
export const HEADER = 127;
/** Its header and first table are in so many bytes, by the format. */
export const FRONT = 16_384;
/** A table has so many tiles at first. */
const TABLE = 4096;

/** Why a file is none of tiles, or none that can be read: a few words after "it can't be read:". */
export class NotTiles extends Error {}

/** The most bytes that something packed may have, and the most rows of a table: an object has 128 MB,
 * and a file may be made to fill it. */
const UNPACKED = 2 ** 23;
const ROWS = 300_000;
const packedStream = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
export const pack = async (bytes: Uint8Array) =>
  new Uint8Array(
    await new Response(
      packedStream(bytes).pipeThrough(new CompressionStream("gzip")),
    ).arrayBuffer(),
  );
/** So many are unpacked at once, of whatever file: a map asks for dozens of tiles together. */
const AT_ONCE = 2;
let going = 0;
const waiting: (() => void)[] = [];
/** What `bytes` are, unpacked. Few bytes may say very many. */
export async function unpack(bytes: Uint8Array, most = UNPACKED): Promise<Uint8Array> {
  if (going < AT_ONCE) going++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await unpacked(bytes, most);
  } finally {
    // its place is the next one's
    const next = waiting.shift();
    if (next) next();
    else going--;
  }
}
async function unpacked(bytes: Uint8Array, most: number): Promise<Uint8Array> {
  const reader = packedStream(bytes).pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new NotTiles("something packed in it is broken");
    });
    if (done) break;
    size += value.length;
    if (size > most) {
      await reader.cancel().catch(() => {});
      throw new NotTiles("something packed in it is too large");
    }
    parts.push(value);
  }
  if (parts.length === 1) return parts[0] as Uint8Array;
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
export const isPacked = (bytes: Uint8Array) => bytes[0] === 0x1f && bytes[1] === 0x8b;

/** Tiles by their numbers, in few bytes each: a country has a million. */
export class Tiles {
  ids: Float64Array;
  runs: Uint32Array;
  offsets: Float64Array;
  lengths: Uint32Array;
  count = 0;

  /** With room for so many at first. */
  constructor(room = 1024) {
    this.ids = new Float64Array(room);
    this.runs = new Uint32Array(room);
    this.offsets = new Float64Array(room);
    this.lengths = new Uint32Array(room);
  }

  /** Gives its memory back. */
  clear() {
    this.ids = new Float64Array(0);
    this.runs = new Uint32Array(0);
    this.offsets = new Float64Array(0);
    this.lengths = new Uint32Array(0);
    this.count = 0;
  }

  add(id: number, run: number, offset: number, length: number) {
    if (this.count === this.ids.length) {
      const room = Math.ceil(this.count * 1.25) + 16;
      const larger = <T extends Float64Array | Uint32Array>(old: T, own: T): T => {
        own.set(old);
        return own;
      };
      this.ids = larger(this.ids, new Float64Array(room));
      this.runs = larger(this.runs, new Uint32Array(room));
      this.offsets = larger(this.offsets, new Float64Array(room));
      this.lengths = larger(this.lengths, new Uint32Array(room));
    }
    this.ids[this.count] = id;
    this.runs[this.count] = run;
    this.offsets[this.count] = offset;
    this.lengths[this.count++] = length;
  }
}

/** A table of contents, unpacked. One whose run is 0 is another table. */
export function tableOf(raw: Uint8Array): Tiles {
  try {
    return rowsOf(raw);
  } catch {
    throw new NotTiles("a table of its tiles is broken");
  }
}
function rowsOf(raw: Uint8Array): Tiles {
  const at = { buf: raw, pos: 0 };
  const count = readVarint(at);
  // each has four numbers of a byte at least: a broken one would be read without end
  if (count * 4 > raw.length || count > ROWS) throw new Error("It has too many rows");
  const out = new Tiles(count);
  let id = 0;
  for (let i = 0; i < count; i++) {
    id += readVarint(at);
    out.add(id, 0, 0, 0);
  }
  for (let i = 0; i < count; i++) out.runs[i] = readVarint(at);
  for (let i = 0; i < count; i++) out.lengths[i] = readVarint(at);
  for (let i = 0; i < count; i++) {
    const offset = readVarint(at);
    out.offsets[i] =
      offset === 0 && i > 0
        ? (out.offsets[i - 1] as number) + (out.lengths[i - 1] as number)
        : offset - 1;
  }
  return out;
}

/** The rows of `table` from `from` to before `to` as a table of contents, each at `places`. They are
 * read where they are: a country has too many for an object each. */
function rawTable(
  { ids, runs, lengths }: Tiles,
  places: Float64Array,
  from: number,
  to: number,
): Uint8Array {
  let bytes = new Uint8Array(1024 + (to - from) * 12);
  let at = 0;
  const write = (value: number) => {
    if (at + 10 > bytes.length) {
      const larger = new Uint8Array(bytes.length * 2);
      larger.set(bytes);
      bytes = larger;
    }
    let n = value;
    while (n > 127) {
      bytes[at++] = (n % 128) | 128;
      n = Math.floor(n / 128);
    }
    bytes[at++] = n;
  };
  write(to - from);
  for (let i = from; i < to; i++)
    write((ids[i] as number) - (i > from ? (ids[i - 1] as number) : 0));
  for (let i = from; i < to; i++) write(runs[i] as number);
  for (let i = from; i < to; i++) write(lengths[i] as number);
  for (let i = from; i < to; i++) {
    const place = places[i] as number;
    const follows = i > from && (places[i - 1] as number) + (lengths[i - 1] as number) === place;
    write(follows ? 0 : place + 1);
  }
  return bytes.subarray(0, at);
}

/** What stands before the tiles. */
export interface Front {
  found: Tiles;
  /** Where each of `found` is among the tiles' bytes, and how many bytes those are. */
  places: Float64Array;
  size: number;
  /** How many tiles there are, and how many pieces that differ. */
  tiles: number;
  pieces: number;
  /** As JSON, packed. */
  metadata: Uint8Array;
  /** A header to begin with: what is not said here stays as it is there. */
  header?: Uint8Array;
  /** How the tiles are packed (1 not at all, 2 gzip), and their kind: 1 vector, 2 PNG, 3 JPEG,
   * 4 WebP, 5 AVIF. */
  packed?: number;
  kind?: number;
  zooms: readonly [least: number, deepest: number];
  /** West, south, east, north. */
  box: readonly [number, number, number, number];
}

/** What a PMTiles file begins with: its header, its tables of contents, its metadata. */
export async function frontOf(its: Front): Promise<Uint8Array> {
  const { found, places, size, tiles, pieces, metadata, box, zooms } = its;
  const { count } = found;
  let leaves: Uint8Array[] = [];
  // one of very many would never go into the first bytes
  let root = count <= 4 * TABLE ? await pack(rawTable(found, places, 0, count)) : undefined;
  for (let each = TABLE; !root || root.length > FRONT - HEADER; each *= 2) {
    leaves = [];
    const tables = new Tiles();
    let at = 0;
    for (let i = 0; i < count; i += each) {
      const leaf = await pack(rawTable(found, places, i, Math.min(count, i + each)));
      tables.add(found.ids[i] as number, 0, at, leaf.length);
      leaves.push(leaf);
      at += leaf.length;
    }
    root = await pack(rawTable(tables, tables.offsets, 0, tables.count));
  }
  const leavesSize = leaves.reduce((n, leaf) => n + leaf.length, 0);
  const metadataAt = HEADER + root.length;
  const leavesAt = metadataAt + metadata.length;
  const dataAt = leavesAt + leavesSize;
  const out = new Uint8Array(dataAt);
  if (its.header) out.set(its.header.subarray(0, HEADER));
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode("PMTiles"));
  view.setUint8(7, 3);
  [
    ...[HEADER, root.length, metadataAt, metadata.length, leavesAt, leavesSize, dataAt, size],
    ...[tiles, count, pieces],
  ].forEach((n, i) => {
    view.setBigUint64(8 + i * 8, BigInt(n), true);
  });
  // whether the tiles lie in the order of their numbers, but for those that are there already
  let clustered = 1;
  let next = 0;
  places.forEach((place, i) => {
    if (i >= count) return;
    if (place === next) next += found.lengths[i] as number;
    else if (place > next) clustered = 0;
  });
  view.setUint8(96, clustered);
  // its tables are packed
  view.setUint8(97, 2);
  if (its.packed !== undefined) view.setUint8(98, its.packed);
  if (its.kind !== undefined) view.setUint8(99, its.kind);
  view.setUint8(100, zooms[0]);
  view.setUint8(101, zooms[1]);
  const degrees = (at: number, n: number) => view.setInt32(at, Math.round(n * 1e7), true);
  box.forEach((n, i) => {
    degrees(102 + i * 4, n);
  });
  view.setUint8(118, Math.min(zooms[1], 10));
  degrees(119, (box[0] + box[2]) / 2);
  degrees(123, (box[1] + box[3]) / 2);
  let at = HEADER;
  for (const part of [root, metadata, ...leaves]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
