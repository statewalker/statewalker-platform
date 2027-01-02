// A PMTiles file (https://github.com/protomaps/PMTiles), read by ranges. Nothing of it is trusted.

import { bytesToHeader, zxyToTileId } from "pmtiles";
import { FRONT, HEADER, NotTiles, type Read, type Tiles, tableOf, unpack } from "./table.js";
import { type Box, KINDS, LARGEST, layersIn, type TileFile, tileOf, WORLD } from "./tiles.js";

/** Tables with so many rows together are kept. One has so many bytes at most. */
const KEPT = 200_000;
const TABLE = 2 ** 23;
/** A table is in one that is in one, and so on, so often. */
const DEEP = 4;

export const isPmtiles = (head: Uint8Array) =>
  new TextDecoder().decode(head.subarray(0, 7)) === "PMTiles";

export async function openPmtiles(read: Read, size: number): Promise<TileFile> {
  const first = await read(0, Math.min(FRONT, size));
  if (first.length < HEADER || !isPmtiles(first)) throw new NotTiles("it is no PMTiles file");
  if (first[7] !== 3) throw new NotTiles("it is a PMTiles file of another version than 3");
  const header = bytesToHeader(first.slice().buffer);
  const kind = KINDS.find(({ number }) => number === (header.tileType as number));
  if (!kind)
    throw new NotTiles("its tiles are neither vector tiles nor PNG, JPEG or WebP pictures");
  for (const how of [header.internalCompression, header.tileCompression] as number[])
    if (how > 2) throw new NotTiles("it is packed in a way that can't be read here");
  const part = async (offset: number, length: number, most: number) => {
    if (!(offset >= 0 && length >= 0 && length <= most && offset + length <= size))
      throw new NotTiles("it is broken or cut off");
    const bytes =
      offset + length <= first.length
        ? first.subarray(offset, offset + length)
        : await read(offset, length);
    if (bytes.length < length) throw new NotTiles("it is cut off");
    return bytes;
  };
  const inner = async (offset: number, length: number) => {
    const bytes = await part(offset, length, TABLE);
    return (header.internalCompression as number) === 2 ? unpack(bytes) : bytes;
  };
  const root = tableOf(await inner(header.rootDirectoryOffset, header.rootDirectoryLength));
  const json = header.jsonMetadataLength
    ? await inner(header.jsonMetadataOffset, header.jsonMetadataLength).then((bytes) => {
        try {
          return (JSON.parse(new TextDecoder().decode(bytes)) ?? {}) as Record<string, unknown>;
        } catch {
          return {};
        }
      })
    : {};

  const leaves = new Map<number, Tiles>();
  const coming = new Map<number, Promise<Tiles>>();
  let rows = 0;
  const leaf = (offset: number, length: number): Tiles | Promise<Tiles> => {
    const here = leaves.get(offset);
    if (here) {
      // the one that was used last is the last to go
      leaves.delete(offset);
      leaves.set(offset, here);
      return here;
    }
    const asked = coming.get(offset);
    if (asked) return asked;
    const its = inner(header.leafDirectoryOffset + offset, length)
      .then((bytes) => {
        const table = tableOf(bytes);
        leaves.set(offset, table);
        rows += table.count;
        for (const [at, old] of leaves) {
          if (rows <= KEPT || at === offset) break;
          leaves.delete(at);
          rows -= old.count;
        }
        return table;
      })
      .finally(() => coming.delete(offset));
    coming.set(offset, its);
    return its;
  };
  const raw = async (z: number, x: number, y: number) => {
    const id = zxyToTileId(z, x, y);
    let table = root;
    for (let depth = 0; depth < DEEP; depth++) {
      let [low, high] = [0, table.count];
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((table.ids[middle] as number) <= id) low = middle + 1;
        else high = middle;
      }
      const i = low - 1;
      if (i < 0) return undefined;
      const [run, offset, length] = [table.runs[i], table.offsets[i], table.lengths[i]] as [
        ...[number, number, number],
      ];
      if (run) {
        if (id >= (table.ids[i] as number) + run) return undefined;
        return part(header.tileDataOffset + offset, length, LARGEST);
      }
      table = await leaf(offset, length);
    }
    throw new NotTiles("its tables are broken");
  };
  const box: Box = [header.minLon, header.minLat, header.maxLon, header.maxLat];
  const text = (name: string) => (typeof json[name] === "string" ? { [name]: json[name] } : {});
  return tileOf(
    {
      zooms: [header.minZoom, Math.min(26, header.maxZoom)],
      box: box[0] < box[2] && box[1] < box[3] ? box : WORLD,
      layers: layersIn(json),
      ...text("name"),
      ...text("attribution"),
    },
    kind,
    raw,
  );
}
