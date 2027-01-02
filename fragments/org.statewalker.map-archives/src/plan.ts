// A region of a large PMTiles file, as a file of its own: which bytes of the large one it has, and what
// stands before them. Only the tables of contents that tell of the region are read, some hundred
// kilobytes of a file of 140 GB. The tiles are copied as they are, each once, in the order of the source,
// so that most of them come in few requests.

import { FRONT, frontOf, type Read, Tiles, tableOf, unpack } from "@statewalker/geo.tile-archives";
import { bytesToHeader, Compression, type Header, TileType } from "pmtiles";
import type { Box } from "./api.js";
import { stretchesOf } from "./world.js";

/** Tables of contents that lie together come in one request of at most so many bytes. */
const TOGETHER = 4 * 2 ** 20;
const AT_ONCE = 6;
/** What the source says of itself. */
export interface Source {
  header: Header;
  root: Tiles;
  /** Its metadata, packed as it is there. */
  metadata: Uint8Array;
  first: Uint8Array;
}

/** Reads what the file begins with; throws when it is no PMTiles file, or one of something else than
 * vector tiles, or pictures of heights. */
export async function openSource(read: Read, heights = false): Promise<Source> {
  const first = await read(0, FRONT);
  const header = bytesToHeader(first.slice().buffer);
  if (header.specVersion !== 3 || header.internalCompression !== Compression.Gzip)
    throw new Error("It is no PMTiles file of version 3");
  const { Mvt, Png, Webp } = TileType;
  if (!(heights ? [Png, Webp] : [Mvt]).includes(header.tileType))
    throw new Error(heights ? "It has no pictures of heights" : "It has no vector tiles");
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
    front: () =>
      frontOf({
        ...{ found, places, size, tiles, pieces, box, metadata: source.metadata },
        header: source.first,
        zooms: [0, detail],
      }),
  };
}
