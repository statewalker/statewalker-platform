// A region of a large PMTiles file, as a file of its own: which bytes of the large one it has, and what
// stands before them. Only the tables of contents that tell of the region are read, some hundred
// kilobytes of a file of 140 GB. The tiles are copied as they are, each once, in the order of the source,
// so that most of them come in few requests.

import { bytesToHeader, Compression, type Header, readVarint } from "pmtiles";
import type { Box } from "./api.js";
import { stretchesOf } from "./world.js";

/** Bytes of the large file. */
export type Read = (offset: number, length: number) => Promise<Uint8Array>;

/** What a PMTiles file begins with. */
const HEADER = 127;
/** Its header and first table are in so many bytes, by the format. */
const FRONT = 16_384;
/** Tables of contents that lie together come in one request of at most so many bytes. */
const TOGETHER = 4 * 2 ** 20;
const AT_ONCE = 6;
/** A table has so many tiles at first. */
const TABLE = 4096;

const through = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream),
    ).arrayBuffer(),
  );
const unpack = (bytes: Uint8Array) => through(bytes, new DecompressionStream("gzip"));
const pack = (bytes: Uint8Array) => through(bytes, new CompressionStream("gzip"));

/** Tiles by their numbers, in few bytes each: a country has a million. */
class Tiles {
  ids = new Float64Array(1024);
  runs = new Float64Array(1024);
  offsets = new Float64Array(1024);
  lengths = new Float64Array(1024);
  count = 0;

  add(id: number, run: number, offset: number, length: number) {
    if (this.count === this.ids.length)
      for (const key of ["ids", "runs", "offsets", "lengths"] as const) {
        const larger = new Float64Array(this.count * 2);
        larger.set(this[key]);
        this[key] = larger;
      }
    this.ids[this.count] = id;
    this.runs[this.count] = run;
    this.offsets[this.count] = offset;
    this.lengths[this.count++] = length;
  }

  *[Symbol.iterator]() {
    for (let i = 0; i < this.count; i++)
      yield {
        id: this.ids[i] as number,
        run: this.runs[i] as number,
        offset: this.offsets[i] as number,
        length: this.lengths[i] as number,
      };
  }
}

/** A table of contents, unpacked. One whose run is 0 is another table. */
function tableOf(raw: Uint8Array): Tiles {
  const at = { buf: raw, pos: 0 };
  const count = readVarint(at);
  const out = new Tiles();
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

/** A table of `[id, run, offset, length]`, packed. */
function rawTable(rows: readonly (readonly [number, number, number, number])[]): Uint8Array {
  let bytes = new Uint8Array(1024 + rows.length * 12);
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
  write(rows.length);
  rows.forEach(([id], i) => {
    write(id - (rows[i - 1]?.[0] ?? 0));
  });
  for (const [, run] of rows) write(run);
  for (const [, , , length] of rows) write(length);
  rows.forEach(([, , offset], i) => {
    const before = rows[i - 1];
    write(before && before[2] + before[3] === offset ? 0 : offset + 1);
  });
  return bytes.subarray(0, at);
}

/** What the source says of itself. */
export interface Source {
  header: Header;
  root: Tiles;
  /** Its metadata, packed as it is there. */
  metadata: Uint8Array;
  first: Uint8Array;
}

/** Reads what the file begins with; throws when it is no PMTiles file of vector tiles. */
export async function openSource(read: Read): Promise<Source> {
  const first = await read(0, FRONT);
  const header = bytesToHeader(first.slice().buffer);
  if (header.specVersion !== 3 || header.internalCompression !== Compression.Gzip)
    throw new Error("It is no PMTiles file of version 3");
  const { rootDirectoryOffset: at, rootDirectoryLength: length } = header;
  const { jsonMetadataOffset, jsonMetadataLength } = header;
  return {
    header,
    root: tableOf(await unpack(first.subarray(at, at + length))),
    metadata: await read(jsonMetadataOffset, jsonMetadataLength),
    first,
  };
}

/** What the source says in words: who made it, its layers. */
export const metadataOf = async (source: Source): Promise<Record<string, unknown>> =>
  JSON.parse(new TextDecoder().decode(await unpack(source.metadata)));

/** The region as a file to be made. */
export interface RegionPlan {
  /** How many tiles it has. */
  tiles: number;
  /** Which bytes of the source follow `front`, one range after another. */
  ranges: { offset: number; length: number }[];
  /** The size of them all. */
  size: number;
  detail: number;
  /** What the file begins with: header, tables, metadata. */
  front(): Promise<Uint8Array>;
}

/** The tiles of `box` down to zoom `detail`. */
export async function planRegion(
  read: Read,
  source: Source,
  box: Box,
  wanted: number,
): Promise<RegionPlan> {
  const { header } = source;
  const detail = Math.min(wanted, header.maxZoom);
  const stretches = stretchesOf(box, detail);
  /** The first stretch that ends after `id`. */
  const after = (id: number) => {
    let low = 0;
    let high = stretches.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((stretches[middle] as [number, number])[1] <= id) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const found = new Tiles();
  type Table = { offset: number; length: number };
  const look = (table: Tiles): Table[] => {
    const below: Table[] = [];
    for (let i = 0; i < table.count; i++) {
      const id = table.ids[i] as number;
      const run = table.runs[i] as number;
      const offset = table.offsets[i] as number;
      const length = table.lengths[i] as number;
      const end =
        run === 0
          ? i + 1 < table.count
            ? (table.ids[i + 1] as number)
            : Number.POSITIVE_INFINITY
          : id + run;
      for (let k = after(id); k < stretches.length; k++) {
        const [from, to] = stretches[k] as [number, number];
        if (from >= end) break;
        if (run === 0) {
          below.push({ offset, length });
          break;
        }
        const first = Math.max(id, from);
        found.add(first, Math.min(end, to) - first, offset, length);
      }
    }
    return below;
  };

  for (let tables = look(source.root); tables.length; ) {
    const requests: Table[][] = [];
    for (const table of tables) {
      const last = requests.at(-1);
      const start = last?.[0]?.offset ?? 0;
      const end = last ? (last.at(-1) as Table).offset + (last.at(-1) as Table).length : -1;
      if (last && end === table.offset && end + table.length - start <= TOGETHER) last.push(table);
      else requests.push([table]);
    }
    tables = [];
    for (let i = 0; i < requests.length; i += AT_ONCE) {
      const answers = await Promise.all(
        requests.slice(i, i + AT_ONCE).map(async (group) => {
          const start = (group[0] as Table).offset;
          const last = group.at(-1) as Table;
          const bytes = await read(
            header.leafDirectoryOffset + start,
            last.offset + last.length - start,
          );
          return { group, start, bytes };
        }),
      );
      for (const { group, start, bytes } of answers)
        for (const { offset, length } of group)
          tables.push(
            ...look(tableOf(await unpack(bytes.subarray(offset - start, offset - start + length)))),
          );
    }
  }

  // each of the source's pieces once, in its order; where each is in the new file
  const order = Uint32Array.from({ length: found.count }, (_, i) => i).sort(
    (a, b) => (found.offsets[a] as number) - (found.offsets[b] as number),
  );
  const ranges: { offset: number; length: number }[] = [];
  const places = new Float64Array(found.count);
  let size = 0;
  let pieces = 0;
  let before = -1;
  for (const i of order) {
    const offset = found.offsets[i] as number;
    const length = found.lengths[i] as number;
    if (offset !== before) {
      const last = ranges.at(-1);
      const at = header.tileDataOffset + offset;
      if (last && last.offset + last.length === at) last.length += length;
      else ranges.push({ offset: at, length });
      size += length;
      pieces++;
      before = offset;
    }
    places[i] = size - length;
  }
  let tiles = 0;
  for (let i = 0; i < found.count; i++) tiles += found.runs[i] as number;

  return {
    tiles,
    ranges,
    size,
    detail,
    async front() {
      const rows = Array.from(
        { length: found.count },
        (_, i) =>
          [
            found.ids[i] as number,
            found.runs[i] as number,
            places[i] as number,
            found.lengths[i] as number,
          ] as const,
      );
      let root = await pack(rawTable(rows));
      let leaves: Uint8Array[] = [];
      for (let each = TABLE; root.length > FRONT - HEADER; each *= 2) {
        leaves = [];
        const tables: [number, number, number, number][] = [];
        let at = 0;
        for (let i = 0; i < rows.length; i += each) {
          const leaf = await pack(rawTable(rows.slice(i, i + each)));
          tables.push([(rows[i] as readonly number[])[0] as number, 0, at, leaf.length]);
          leaves.push(leaf);
          at += leaf.length;
        }
        root = await pack(rawTable(tables));
      }
      const leavesSize = leaves.reduce((n, leaf) => n + leaf.length, 0);
      const metadataAt = HEADER + root.length;
      const leavesAt = metadataAt + source.metadata.length;
      const dataAt = leavesAt + leavesSize;
      const out = new Uint8Array(dataAt);
      out.set(source.first.subarray(0, HEADER));
      const view = new DataView(out.buffer);
      [
        HEADER,
        root.length,
        metadataAt,
        source.metadata.length,
        leavesAt,
        leavesSize,
        dataAt,
        size,
        tiles,
        rows.length,
        pieces,
      ].forEach((n, i) => {
        view.setBigUint64(8 + i * 8, BigInt(n), true);
      });
      // whether the tiles lie in the order of their numbers, but for those that are there already
      let clustered = 1;
      let next = 0;
      places.forEach((place, i) => {
        if (place === next) next += found.lengths[i] as number;
        else if (place > next) clustered = 0;
      });
      view.setUint8(96, clustered);
      view.setUint8(100, 0);
      view.setUint8(101, detail);
      const degrees = (at: number, n: number) => view.setInt32(at, Math.round(n * 1e7), true);
      box.forEach((n, i) => {
        degrees(102 + i * 4, n);
      });
      view.setUint8(118, Math.min(detail, 10));
      degrees(119, (box[0] + box[2]) / 2);
      degrees(123, (box[1] + box[3]) / 2);
      let at = HEADER;
      for (const part of [root, source.metadata, ...leaves]) {
        out.set(part, at);
        at += part.length;
      }
      return out;
    },
  };
}
