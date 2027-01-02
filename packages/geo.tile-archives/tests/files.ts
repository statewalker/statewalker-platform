// MBTiles files as SQLite itself writes them, and what it answers.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import type { Read } from "../src/index.js";

export const PLAIN = `create table tiles (zoom_level integer, tile_column integer, tile_row integer, tile_data blob);
  create unique index tile_index on tiles (zoom_level, tile_column, tile_row);`;
export const SHALLOW = `create table tiles_shallow (zoom_level integer, tile_column integer, tile_row integer,
    tile_data_id integer, primary key (zoom_level, tile_column, tile_row)) without rowid;
  create table tiles_data (tile_data_id integer primary key, tile_data blob);
  create view tiles as select zoom_level, tile_column, tile_row, tile_data
    from tiles_shallow join tiles_data using (tile_data_id);`;
export const NAMED = `create table map (zoom_level integer, tile_column integer, tile_row integer, tile_id text, grid_id text);
  create table images (tile_data blob, tile_id text);
  create unique index map_index on map (zoom_level, tile_column, tile_row);
  create unique index images_id on images (tile_id);
  create view tiles as select zoom_level, tile_column, tile_row, tile_data from map join images using (tile_id);`;

export interface Made {
  bytes: Uint8Array;
  read: Read;
  /** What SQLite gives for a tile. */
  asked: Map<string, Uint8Array>;
}

/** A tile that differs from others, from some bytes to many pages. */
export function some(n: number, packed = true): Uint8Array {
  const size = [40, 600, 5000, 60_000][n % 4] as number;
  let seed = n + 1;
  const bytes = Uint8Array.from({ length: size }, () => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return seed >> 16;
  });
  bytes[0] = 0x1a;
  return packed ? new Uint8Array(gzipSync(bytes)) : bytes;
}
export const readOf =
  (bytes: Uint8Array): Read =>
  async (offset, length) =>
    bytes.subarray(offset, offset + length);

export function mbtiles(
  schema: string,
  { page = 4096, zoom = 4, tile = some, said = {} as Record<string, string>, text = "UTF-8" } = {},
): Made {
  const folder = mkdtempSync(join(tmpdir(), "mbtiles-"));
  const path = join(folder, "a.mbtiles");
  const db = new DatabaseSync(path);
  db.exec(
    `pragma page_size = ${page}; pragma encoding = '${text}'; create table metadata (name text, value text); ${schema}`,
  );
  const note = db.prepare("insert into metadata values (?, ?)");
  const all = {
    ...{
      name: "Trial",
      format: "pbf",
      minzoom: "0",
      maxzoom: String(zoom),
      bounds: "-180,-85,180,85",
    },
    json: JSON.stringify({ vector_layers: [{ id: "water" }, { id: "roads" }] }),
    ...said,
  };
  for (const [name, value] of Object.entries(all)) note.run(name, value);
  const has = (table: string) =>
    !!db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(table);
  const places = has("tiles_shallow") ? "tiles_shallow" : has("map") ? "map" : "tiles";
  db.exec("begin");
  const seas = new Set<number>();
  let n = 0;
  for (let z = 0; z <= zoom; z++)
    for (let x = 0; x < 2 ** z; x++)
      for (let row = 0; row < 2 ** z; row++) {
        n++;
        if (n % 11 === 0) continue;
        // every third is the sea
        const which = n % 3 ? n : 4;
        const bytes = tile(which);
        if (places === "tiles") {
          db.prepare(
            "insert into tiles (zoom_level, tile_column, tile_row, tile_data) values (?, ?, ?, ?)",
          ).run(z, x, row, bytes);
          continue;
        }
        const id = places === "map" ? `tile ${which}é` : which;
        const by = places === "map" ? "tile_id" : "tile_data_id";
        db.prepare(
          `insert into ${places} (zoom_level, tile_column, tile_row, ${by}) values (?, ?, ?, ?)`,
        ).run(z, x, row, id);
        if (!seas.has(which))
          db.prepare(
            `insert into ${places === "map" ? "images" : "tiles_data"} (${by}, tile_data) values (?, ?)`,
          ).run(id, bytes);
        seas.add(which);
      }
  db.exec("commit");
  const asked = new Map<string, Uint8Array>();
  for (const row of db.prepare("select * from tiles").all() as Record<
    string,
    number & Uint8Array
  >[])
    asked.set(
      `${row.zoom_level}/${row.tile_column}/${2 ** (row.zoom_level as number) - 1 - (row.tile_row as number)}`,
      row.tile_data as Uint8Array,
    );
  db.close();
  const bytes = new Uint8Array(readFileSync(path));
  rmSync(folder, { recursive: true });
  return { bytes, read: readOf(bytes), asked };
}
