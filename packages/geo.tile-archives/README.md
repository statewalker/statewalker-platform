# @statewalker/geo.tile-archives

Files of map tiles, PMTiles and MBTiles, read by ranges. A map asks for one tile, and some kilobytes of a file of many gigabytes are read to find it, wherever the file lies: on a disk, in a browser, in R2 or behind HTTP. An MBTiles file is a SQLite database, and it is read here without SQLite: a few pages of the file lead to the tile. Such a file can also be written again as PMTiles. Everything is plain TypeScript that runs in a Durable Object and in a browser.

## Provides

- **`openTiles(read, size)`** opens a file by what it begins with. It answers whether its tiles are vector tiles or pictures, their zooms, the area they cover, the layers in them, whom to credit, and `tile(z, x, y)`, unpacked. A place without a tile is `undefined`.
- **`turned(read, size)`** says how an MBTiles file is written as PMTiles: how many tiles and bytes it will have, and `bytes()`, the new file piece by piece. Tiles that are the same are written once. `begins(read, size)` tells before whether the file can be one.
- **`NotTiles`** is thrown for a file that can't be read, with the reason in a few words.
- **`tableOf`, `frontOf`, `Tiles`**: the tables of contents of a PMTiles file, read and written, for a fragment that makes such files itself.

## Requires

- `pmtiles`, for the numbers of the tiles and the header of a PMTiles file.
- `CompressionStream` and `DecompressionStream`, which every host has.

## Use

```ts
import { openTiles, turned } from "@statewalker/geo.tile-archives";

const read = async (offset: number, length: number) => bytes.subarray(offset, offset + length);

const town = await openTiles(read, bytes.length);
town.layers; // ["water", "roads", "buildings"]
const tile = await town.tile(14, 8299, 5636); // a vector tile, as the map takes it

const plan = await turned(read, bytes.length); // { tiles: 21_345, size: 88_120_332 }
for await (const part of plan.bytes()) await out.write(part);
```

## Architecture

```
openTiles ─▶ PMTiles: header ─▶ root table ─▶ a table below ─▶ the tile's bytes
          └▶ MBTiles: schema ─▶ index ─▶ row ─▶ (the row of its data) ─▶ pages of the tile

turned:  rows, once ─▶ where each tile lies ─▶ header and tables ─┐
         rows, again ─────────────────────────▶ the tiles ────────┴─▶ PMTiles
```

- **The reader of SQLite knows what such files need**: tables with and without numbers of rows, indexes, values that go on in other pages, and the texts of `create table`, which say how the columns lie. It finds a row by a key of a table or an index, and walks through all rows. It doesn't know SQL, and it reads no `-wal` file beside the database.
- **Three forms of MBTiles are known**: one table of tiles; places in `tiles_shallow` and tiles in `tiles_data`, as Planetiler writes them; and `map` with `images`, as Mapbox and Tippecanoe do. A file without an index on its places can't be shown, and can be turned.
- **Nothing in a file is trusted.** Every length and place is checked against the file's size, a tree of pages that leads in a circle ends after as many pages as the file has, the rows of a table can't be longer together than the file, and what is unpacked has a limit. A file of some kilobytes that is made to take minutes or hundreds of megabytes is refused.
- **Turning a file reads it twice and keeps no tile in memory**, only where each of them lies: up to 500,000 tiles, which fits into the 128 MB of a Durable Object. The tiles are written in the order in which they lie in the MBTiles file, which PMTiles allows.

## Test

`tests/tiles.test.ts`, over files that SQLite itself writes: every place of eight forms of MBTiles has the tile that SQLite gives, before and after it is turned, and the format's own reader agrees; pictures; few bytes read of a large file; hundreds of broken files, which end with a reason; and files that are made to take much time or memory.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Shared code**, beside the layers: a library that several fragments are built with; it knows nothing of the platform.

- Builds on: nothing.
- Used by: [`org.statewalker.geo-layers`](../../fragments/org.statewalker.geo-layers), [`org.statewalker.map-archives`](../../fragments/org.statewalker.map-archives).
<!-- layer:end -->
