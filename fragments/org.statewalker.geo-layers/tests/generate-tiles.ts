// Writes tests/tiles.json: small MBTiles files as SQLite itself makes them, as the tests run where
// there is no SQLite to make files with too. Run it with `node tests/generate-tiles.ts`.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";

const folder = mkdtempSync(join(tmpdir(), "tiles-"));
function file(format: string, tile: (z: number, x: number, row: number) => Uint8Array): string {
  const path = join(folder, `${format}.mbtiles`);
  const db = new DatabaseSync(path);
  db.exec(`pragma page_size = 1024; create table metadata (name text, value text);
    create table tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob);
    create unique index tile_index on tiles (zoom_level, tile_column, tile_row);`);
  for (const [name, value] of Object.entries({
    ...{ name: "Trial", format, minzoom: "0", maxzoom: "2", bounds: "-10,40,30,60" },
    attribution: '<a href="https://example.org">&copy; Somebody</a>',
    ...(format === "pbf" && { json: JSON.stringify({ vector_layers: [{ id: "water" }] }) }),
  }))
    db.prepare("insert into metadata values (?, ?)").run(name, value);
  for (let z = 0; z <= 2; z++)
    for (let x = 0; x < 2 ** z; x++)
      for (let row = 0; row < 2 ** z; row++)
        // one place has none
        if (!(z === 2 && x === 3 && row === 3))
          db.prepare("insert into tiles values (?, ?, ?, ?)").run(z, x, row, tile(z, x, row));
  db.close();
  return readFileSync(path).toString("base64");
}
// a layer "water" with one point that says where it is, by hand: fields of a vector tile
const text = (s: string) => [...Buffer.from(s)];
const field = (n: number, bytes: number[]) => [(n << 3) | 2, bytes.length, ...bytes];
const vector = (z: number, x: number, row: number) => {
  const place = `${z}/${x}/${2 ** z - 1 - row}`;
  const feature = [...field(2, [0, 0]), 0x18, 1, ...field(4, [9, 50, 34])];
  const layer = [
    ...[0x78, 2],
    ...field(1, text("water")),
    ...field(2, feature),
    ...field(3, text("at")),
    ...field(4, field(1, text(place))),
    ...[0x28, 0x80, 0x20],
  ];
  return new Uint8Array(gzipSync(Uint8Array.from(field(3, layer))));
};
// the smallest picture there is
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
writeFileSync(
  new URL("./tiles.json", import.meta.url),
  `${JSON.stringify({ vector: file("pbf", vector), pictures: file("png", () => PNG) }, null, 2)}\n`,
);
rmSync(folder, { recursive: true });
