import { openMbtiles } from "./mbtiles.js";
import { isPmtiles, openPmtiles } from "./pmtiles.js";
import { isDatabase } from "./sqlite.js";
import { NotTiles, type Read } from "./table.js";
import type { TileFile } from "./tiles.js";

export { begins, MOST, type Turned, turned } from "./mbtiles.js";
export {
  FRONT,
  type Front,
  frontOf,
  NotTiles,
  type Read,
  Tiles,
  tableOf,
  unpack,
} from "./table.js";
export type { Box, TileFile } from "./tiles.js";

/** Opens a file of map tiles of `size` bytes, by what it begins with; throws `NotTiles`, which says
 * why, when it is none. */
export async function openTiles(read: Read, size: number): Promise<TileFile> {
  const head = await read(0, Math.min(16, size));
  if (isPmtiles(head)) return openPmtiles(read, size);
  if (isDatabase(head)) return openMbtiles(read, size);
  throw new NotTiles("it is neither a PMTiles nor an MBTiles file");
}
