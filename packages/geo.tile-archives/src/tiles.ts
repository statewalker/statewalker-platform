// What a file of tiles is, whatever its format.

import { isPacked, NotTiles, unpack } from "./table.js";

export type Box = readonly [west: number, south: number, east: number, north: number];
export const WORLD: Box = [-180, -85.051_128, 180, 85.051_128];

/** What tiles are: as MBTiles names them, and as PMTiles numbers them. */
export const KINDS = [
  { name: "pbf", number: 1, type: "application/vnd.mapbox-vector-tile" },
  { name: "png", number: 2, type: "image/png" },
  { name: "jpg", number: 3, type: "image/jpeg" },
  { name: "webp", number: 4, type: "image/webp" },
] as const;
export type Kind = (typeof KINDS)[number];

/** By its first bytes. */
export function kindOf(bytes: Uint8Array): Kind {
  const [a, b] = bytes;
  if (a === 0x89 && b === 0x50) return KINDS[1];
  if (a === 0xff && b === 0xd8) return KINDS[2];
  if (a === 0x52 && b === 0x49 && bytes[8] === 0x57) return KINDS[3];
  // a vector tile begins with a layer
  if (a === 0x1a || isPacked(bytes)) return KINDS[0];
  throw new NotTiles("its tiles are neither vector tiles nor PNG, JPEG or WebP pictures");
}

/** One tile has so many bytes at most, packed or not: a map of them has dozens. */
export const LARGEST = 2 ** 22;

/** What a file says of itself. */
export interface Said {
  zooms: readonly [least: number, deepest: number];
  box: Box;
  /** The layers in its vector tiles. */
  layers: string[];
  name?: string;
  /** Whom to name beside the map. It may have HTML in it. */
  attribution?: string;
}
export interface TileFile extends Said {
  vector: boolean;
  /** What a tile is, as HTTP says it. */
  type: string;
  /** One tile, unpacked; undefined when there is none. */
  tile(z: number, x: number, y: number): Promise<Uint8Array | undefined>;
}

export function layersIn(json: Record<string, unknown>): string[] {
  const all = Array.isArray(json.vector_layers) ? json.vector_layers : [];
  const names = all.map((layer) => (layer as { id?: unknown } | null)?.id);
  return [...new Set(names.filter((id): id is string => typeof id === "string"))].slice(0, 200);
}

export const tileOf = (
  said: Said,
  kind: Kind,
  raw: (z: number, x: number, y: number) => Promise<Uint8Array | undefined>,
): TileFile => ({
  ...said,
  vector: kind.number === 1,
  type: kind.type,
  async tile(z, x, y) {
    const side = 2 ** z;
    if (![z, x, y].every((n) => Number.isInteger(n) && n >= 0) || x >= side || y >= side)
      return undefined;
    if (z < said.zooms[0] || z > said.zooms[1]) return undefined;
    const bytes = await raw(z, x, y);
    return bytes && isPacked(bytes) ? unpack(bytes, LARGEST) : bytes;
  },
});
