import { gunzipSync, gzipSync } from "node:zlib";
import { PMTiles } from "pmtiles";
import { describe, expect, it } from "vitest";
import { NotTiles, openTiles, type TileFile, turned, unpack } from "../src/index.js";
import { type Made, mbtiles, NAMED, PLAIN, readOf, SHALLOW, some } from "./files.js";

const plainOf = (bytes: Uint8Array) =>
  bytes[0] === 0x1f ? new Uint8Array(gunzipSync(bytes)) : bytes;
/** Every place of the first zooms is as SQLite says, those with no tile too. */
async function same(file: TileFile, { asked }: Made, zoom = 4) {
  for (let z = 0; z <= zoom; z++)
    for (let x = 0; x < 2 ** z; x++)
      for (let y = 0; y < 2 ** z; y++) {
        const wanted = asked.get(`${z}/${x}/${y}`);
        const had = await file.tile(z, x, y);
        if (!wanted !== !had || (wanted && had && Buffer.compare(plainOf(wanted), had)))
          throw new Error(`${z}/${x}/${y} is another tile`);
      }
}
async function written(made: Made) {
  const plan = await turned(made.read, made.bytes.length);
  const parts: Uint8Array[] = [];
  for await (const part of plan.bytes()) parts.push(part);
  const bytes = new Uint8Array(Buffer.concat(parts));
  expect(bytes.length).toBe(plan.size);
  expect(plan.tiles).toBe(made.asked.size);
  return bytes;
}

const FORMS: [string, string, Parameters<typeof mbtiles>[1]?][] = [
  ["one table", PLAIN],
  ["one table in small pages", PLAIN, { page: 512 }],
  ["one table in large pages", PLAIN, { page: 65_536 }],
  ["shallow tables (Planetiler)", SHALLOW],
  ["tiles by name (Mapbox, Tippecanoe)", NAMED],
  ["texts in UTF-16", NAMED, { text: "UTF-16le" }],
  [
    "a key of the table, other order and quotes",
    `create table tiles ("tile_data" blob /* , no */, [tile_row] int not null, \`tile_column\` int, zoom_level int, -- a, (b
      constraint "its key" primary key (tile_row, zoom_level, tile_column));`,
  ],
  [
    "one table without numbers of rows",
    "create table tiles (zoom_level int, tile_column int, tile_row int, tile_data blob, primary key (zoom_level, tile_column, tile_row)) without rowid;",
  ],
];

describe("MBTiles", () => {
  it.each(FORMS)("%s: the tiles that SQLite gives", async (_, schema, options) => {
    const made = mbtiles(schema, options);
    const file = await openTiles(made.read, made.bytes.length);
    expect(file).toMatchObject({
      ...{ vector: true, layers: ["water", "roads"], name: "Trial" },
      zooms: [0, options?.zoom ?? 4],
      box: [-180, -85, 180, 85],
    });
    await same(file, made, options?.zoom);
  });
  it.each(FORMS)("%s: the same tiles as PMTiles", async (_, schema, options) => {
    const made = mbtiles(schema, options);
    const bytes = await written(made);
    const file = await openTiles(readOf(bytes), bytes.length);
    expect(file).toMatchObject({ vector: true, layers: ["water", "roads"], name: "Trial" });
    await same(file, made, options?.zoom);
    // and as the format's own reader sees it
    const own = new PMTiles({
      getKey: () => "a",
      getBytes: async (offset, length) => ({ data: bytes.slice(offset, offset + length).buffer }),
    });
    for (const [place, tile] of [...made.asked].slice(0, 40)) {
      const [z, x, y] = place.split("/").map(Number) as [number, number, number];
      expect(new Uint8Array((await own.getZxy(z, x, y))?.data ?? [])).toEqual(plainOf(tile));
    }
    // the sea is there once
    const all = [...made.asked.values()].reduce((n, tile) => n + tile.length, 0);
    expect(bytes.length).toBeLessThan(all);
  });

  it("takes pictures for pictures, told or not", async () => {
    const png = (n: number) => {
      const bytes = some(n, false);
      bytes.set([0x89, 0x50, 0x4e, 0x47]);
      return bytes;
    };
    for (const format of ["png", ""]) {
      const made = mbtiles(PLAIN, { zoom: 3, tile: png, said: { format } });
      const file = await openTiles(made.read, made.bytes.length);
      expect(file).toMatchObject({ vector: false, type: "image/png" });
      await same(file, made, 3);
      const bytes = await written(made);
      const turnedFile = await openTiles(readOf(bytes), bytes.length);
      expect(turnedFile).toMatchObject({ vector: false, type: "image/png" });
      await same(turnedFile, made, 3);
    }
  });

  it("turns one without an index, which it can't show", async () => {
    const made = mbtiles(PLAIN.replace(/create unique.*/, ""), { zoom: 3 });
    await expect(openTiles(made.read, made.bytes.length)).rejects.toThrow("no index");
    const bytes = await written(made);
    await same(await openTiles(readOf(bytes), bytes.length), made, 3);
  });

  it("asks for few bytes of a large file", async () => {
    const made = mbtiles(PLAIN, { zoom: 6 });
    let asked = 0;
    const read = async (offset: number, length: number) => {
      asked += length;
      return made.bytes.subarray(offset, offset + length);
    };
    const file = await openTiles(read, made.bytes.length);
    await file.tile(6, 20, 20);
    expect(made.bytes.length).toBeGreaterThan(20_000_000);
    expect(asked).toBeLessThan(600_000);
    // the file of 20 MB is made here
  }, 30_000);

  it("holds no more tiles than it can", async () => {
    const made = mbtiles(PLAIN, { zoom: 3 });
    await expect(turned(made.read, made.bytes.length, 20)).rejects.toThrow("more than 20 tiles");
  });
});

describe("a broken file", () => {
  const nothing = new Uint8Array(0);
  it("says why it can't be read", async () => {
    const text = new TextEncoder().encode("a,b,c\n".repeat(100));
    for (const bytes of [nothing, text]) {
      await expect(openTiles(readOf(bytes), bytes.length)).rejects.toThrow("neither");
    }
    const other = mbtiles(
      `${PLAIN} alter table tiles rename column tile_data to x; create view v as select 1;
      create table t (tile_data); drop table t; alter table tiles rename to tiles_old;
      create table tiles (zoom_level, tile_column, tile_row, tile_data);`,
      { zoom: 0 },
    );
    await expect(openTiles(other.read, other.bytes.length)).rejects.toThrow(NotTiles);
  });

  // one that is read without end would stop the test
  it.each([
    ["MBTiles", PLAIN],
    ["shallow MBTiles", SHALLOW],
    ["PMTiles", ""],
  ])("%s with wrong bytes ends with a reason", async (_, schema) => {
    const made = mbtiles(schema || PLAIN, { zoom: 3, page: 1024 });
    const good = schema ? made.bytes : await written(made);
    let seed = 7;
    const next = (most: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed % most;
    };
    let refused = 0;
    for (let n = 0; n < 150; n++) {
      let bytes = good.slice();
      if (n % 5 === 0) bytes = bytes.subarray(0, next(bytes.length));
      else
        for (let i = 0; i < 1 + (n % 40); i++)
          // mostly in the first pages: what the trees are
          bytes[next(n % 2 ? 6000 : bytes.length)] = next(256);
      let reads = 0;
      const read = async (offset: number, length: number) => {
        if (++reads > 20_000) throw new Error("It reads without end");
        return bytes.subarray(offset, offset + length);
      };
      try {
        const file = await openTiles(read, bytes.length);
        for (let y = 0; y < 8; y++) await file.tile(3, y, y);
        if (schema) for await (const _ of (await turned(read, bytes.length)).bytes());
      } catch (e) {
        if (!(e instanceof NotTiles)) throw e;
        refused++;
      }
    }
    expect(refused).toBeGreaterThan(30);
  });

  it("is read no further when a tree goes round", async () => {
    const made = mbtiles(PLAIN, { zoom: 5, page: 512 });
    const bytes = made.bytes.slice();
    const view = new DataView(bytes.buffer);
    // every page that has others below leads to itself
    for (let n = 2; n <= bytes.length / 512; n++) {
      const at = (n - 1) * 512;
      if (bytes[at] !== 5 && bytes[at] !== 2) continue;
      view.setUint32(at + 8, n);
      for (let i = 0; i < view.getUint16(at + 3); i++)
        view.setUint32(at + view.getUint16(at + 12 + 2 * i), n);
    }
    await expect(openTiles(readOf(bytes), bytes.length)).rejects.toThrow("broken");
    await expect(turned(readOf(bytes), bytes.length)).rejects.toThrow("broken");
  });
});

describe("a file that is made to take long, or much", () => {
  /** A PMTiles file with this table and these words. */
  const pmtiles = (table: Uint8Array, said: object = {}) => {
    const [root, json] = [gzipSync(table), gzipSync(JSON.stringify(said))];
    const bytes = new Uint8Array(127 + root.length + json.length);
    const view = new DataView(bytes.buffer);
    bytes.set(new TextEncoder().encode("PMTiles"));
    bytes[7] = 3;
    const end = BigInt(bytes.length);
    const places = [127, root.length, 127 + root.length, json.length].map(BigInt);
    for (const [i, n] of [...places, end, 0n, end, 0n].entries())
      view.setBigUint64(8 + i * 8, n, true);
    bytes.set([1, 2, 2, 1, 0, 3], 96);
    bytes.set(root, 127);
    bytes.set(json, 127 + root.length);
    return bytes;
  };
  const opened = (bytes: Uint8Array) => openTiles(readOf(bytes), bytes.length);

  it("is no table of more rows than an object holds, and none that ends in a number", async () => {
    const empty = await opened(pmtiles(Uint8Array.from([0])));
    expect(await empty.tile(0, 0, 0)).toBeUndefined();
    // a few kilobytes that are a million rows
    const many = new Uint8Array(6_000_000).fill(1);
    many.set([0x80, 0x89, 0x7a]);
    await expect(opened(pmtiles(many))).rejects.toThrow(NotTiles);
    await expect(opened(pmtiles(new Uint8Array(70_000_000)))).rejects.toThrow("too large");
    await expect(unpack(gzipSync(new Uint8Array(5_000_000)), 4_000_000)).rejects.toThrow("large");
    const cut = Uint8Array.from([1, 0x80, 0x80, 0x80, 0x80, 0x80]);
    await expect(opened(pmtiles(cut))).rejects.toThrow(NotTiles);
  });

  it("has no more in its rows than it has itself", async () => {
    const made = mbtiles(PLAIN, { zoom: 2, page: 4096, tile: () => some(0) });
    const bytes = made.bytes.slice();
    const view = new DataView(bytes.buffer);
    // each row of a page is the first one of them, which says that it has 30 MB in a page of its own
    for (let at = 4096; at < bytes.length; at += 4096) {
      const count = view.getUint16(at + 3);
      if (bytes[at] !== 13 || count < 4) continue;
      const row = at + view.getUint16(at + 8);
      const last = at / 4096 + 1;
      bytes.set([0x8e, 0xa7, 0x80, 0x00, 1, 3, 0, 0], row);
      for (let i = 1; i < count; i++) view.setUint16(at + 8 + 2 * i, view.getUint16(at + 8));
      view.setUint32(at, last);
    }
    const start = performance.now();
    await expect(opened(bytes)).rejects.toThrow(NotTiles);
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("has a text of a table that is read once", async () => {
    const names = `, "${"[".repeat(30_000)}" int`;
    const made = mbtiles(PLAIN.replace("blob)", `blob${names})`), { zoom: 2 });
    const start = performance.now();
    await same(await openTiles(made.read, made.bytes.length), made, 2);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

it("has the zooms that its tiles have, whatever it says", async () => {
  const made = mbtiles(PLAIN, { zoom: 4, said: { maxzoom: "2", minzoom: "" } });
  const file = await openTiles(made.read, made.bytes.length);
  expect(file.zooms).toEqual([0, 4]);
  await same(file, made, 4);
});
