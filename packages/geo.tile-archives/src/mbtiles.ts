// An MBTiles file: a SQLite file with a table of tiles, or one that says where each tile is and another
// with the tiles that differ (https://github.com/mapbox/mbtiles-spec). Its rows count from the south.

import { zxyToTileId } from "pmtiles";
import { Database, type Row, type Table } from "./sqlite.js";
import { frontOf, isPacked, NotTiles, pack, type Read, Tiles } from "./table.js";
import {
  type Box,
  KINDS,
  kindOf,
  LARGEST,
  layersIn,
  type Said,
  type TileFile,
  tileOf,
  WORLD,
} from "./tiles.js";

const PLACE = ["zoom_level", "tile_column", "tile_row"] as const;
const DATA = "tile_data";
/** So many tiles can be written as PMTiles: where they all are is kept in memory, and an object has
 * 128 MB. */
export const MOST = 500_000;
/** And so many rows are looked at, some of which have none. */
const ROWS = (most: number) => 4 * most;

/** Where the tiles are. */
interface Places {
  places: Table;
  /** The tiles, when they are not with their places, and the column that tells which is where. */
  tiles?: { table: Table; by: string };
}
function placesIn({ tables }: Database): Places {
  const all = [...tables.values()].filter((table) =>
    PLACE.every((column) => table.columns.includes(column)),
  );
  const whole = all.find(({ columns }) => columns.includes(DATA));
  if (whole) return { places: whole };
  for (const places of all)
    for (const table of tables.values()) {
      if (!table.columns.includes(DATA)) continue;
      const by = table.columns.find(
        (column) => column !== DATA && places.columns.includes(column) && /id$/.test(column),
      );
      if (by) return { places, tiles: { table, by } };
    }
  throw new NotTiles("it has no table of tiles");
}

async function saidIn(database: Database): Promise<Map<string, string>> {
  const table = database.tables.get("metadata");
  const said = new Map<string, string>();
  if (!table) return said;
  const order = database.order(table);
  const [name, value] = [order.indexOf("name"), order.indexOf("value")];
  let size = 0;
  for await (const row of database.rows(table)) {
    const values = await row.all();
    const [key, its] = [values[name], values[value]];
    if (typeof key !== "string" || its === null || its === undefined) continue;
    const text = typeof its === "object" ? new TextDecoder().decode(its) : String(its);
    size += text.length;
    if (size > 2 ** 22 || said.size > 10_000) throw new NotTiles("it says too much of itself");
    said.set(key, text);
  }
  return said;
}

function jsonIn(said: Map<string, string>): Record<string, unknown> {
  try {
    return (JSON.parse(said.get("json") ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
/** What it says of itself. `zooms`: those of its tiles, when they are known. */
function headOf(said: Map<string, string>, zooms?: [number, number]): Said {
  const json = jsonIn(said);
  const number = (name: string, other: number) => {
    const n = Number.parseFloat(said.get(name) ?? "");
    return Number.isInteger(n) && n >= 0 && n <= 26 ? n : other;
  };
  const box = (said.get("bounds") ?? "").split(",").map(Number);
  const isBox =
    box.length === 4 &&
    box.every((n, i) => Number.isFinite(n) && Math.abs(n) <= (i % 2 ? 90 : 180)) &&
    (box[0] as number) < (box[2] as number) &&
    (box[1] as number) < (box[3] as number);
  // it may not say it, and a tile that is deeper would never be asked for
  const [least, deepest] = zooms ?? [number("minzoom", 0), number("maxzoom", 22)];
  const text = (name: string) => (said.get(name) ? { [name]: said.get(name) } : {});
  return {
    zooms: [least, Math.max(least, deepest)],
    box: isBox ? (box as unknown as Box) : WORLD,
    layers: layersIn(json),
    ...text("name"),
    ...text("attribution"),
  };
}

export async function openMbtiles(read: Read, size: number): Promise<TileFile> {
  const database = await Database.open(read, size);
  const { places, tiles } = placesIn(database);
  const said = await saidIn(database);
  const place = database.finder(places, PLACE);
  const data = tiles && database.finder(tiles.table, [tiles.by]);
  if (!place || data === null)
    throw new NotTiles("its tiles have no index: turned into a PMTiles file it can be shown");
  const raw = async (z: number, x: number, y: number) => {
    const row = await place([z, x, 2 ** z - 1 - y]);
    const its = tiles ? row && (await data?.([row(tiles.by) ?? null])) : row;
    const bytes = its?.(DATA);
    return bytes instanceof Uint8Array ? bytes : undefined;
  };
  const ends = (await database.ends(places, PLACE[0]))?.map((z) => Math.max(0, Math.min(26, z)));
  const kind = said.get("format")?.toLowerCase().replace("jpeg", "jpg");
  return tileOf(
    headOf(said, ends as [number, number] | undefined),
    KINDS.find(({ name }) => name === kind) ?? (await firstKind()),
    raw,
  );

  /** What its first tile is, when it doesn't say. */
  async function firstKind() {
    const { table } = tiles ?? { table: places };
    const at = database.order(table).indexOf(DATA);
    for await (const row of database.rows(table)) {
      const bytes = (await row.all())[at];
      if (bytes instanceof Uint8Array && bytes.length) return kindOf(bytes);
    }
    throw new NotTiles("it has no tiles");
  }
}

/** A name as a number: two of one file's that are the same are found out (`sorted`). */
function numberOf(text: string): number {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}
const refOf = (value: unknown) =>
  typeof value === "number" ? value : typeof value === "string" ? numberOf(value) : undefined;

/** An MBTiles file as a PMTiles file to be written. */
export interface Turned {
  tiles: number;
  /** Of the new file. */
  size: number;
  bytes(): AsyncGenerator<Uint8Array>;
}

/** Whether it can be one that is `turned`: throws `NotTiles` when its tables are not those. */
export const begins = async (read: Read, size: number): Promise<void> => {
  placesIn(await Database.open(read, size));
};
/** The same tiles as a PMTiles file. The file is read through twice: where its tiles are, then the
 * tiles, which are written in the order in which they lie there. `most`: of tiles. */
export async function turned(read: Read, size: number, most = MOST): Promise<Turned> {
  const database = await Database.open(read, size);
  database.far(true);
  const { places, tiles } = placesIn(database);
  const said = await saidIn(database);

  // the tiles that differ, in the order of their rows
  const { table, by } = tiles ?? { table: places, by: undefined };
  const order = database.order(table);
  const dataAt = order.indexOf(DATA);
  const byAt = by === undefined || by === table.numbered ? -1 : order.indexOf(by);
  const pieces = new Tiles();
  /** A tile that is there many times, such as the sea, by what it holds; for whom nothing else tells it. */
  const small = new Map<string, number>();
  /** A bit for each row whose tile is not written. */
  const skipped = new Uint8Array(Math.ceil(ROWS(most) / 8));
  const skip = (n: number) => {
    (skipped[n >> 3] as number) |= 1 << (n & 7);
  };
  let total = 0;
  let packed: boolean | undefined;
  let kind: (typeof KINDS)[number] | undefined;
  const at = PLACE.map((column) => database.order(places).indexOf(column));
  const found = new Tiles();
  const idIn = (row: Row): number | undefined => {
    const [z, x, south] = at.map((i) => row[i]) as number[];
    if (z === undefined || x === undefined || south === undefined) return undefined;
    const side = 2 ** z;
    const isPlace =
      [z, x, south].every(Number.isInteger) && z >= 0 && z <= 26 && x >= 0 && x < side;
    return isPlace && south >= 0 && south < side ? zxyToTileId(z, x, side - 1 - south) : undefined;
  };
  const tooMany = () => {
    throw new NotTiles(`it has more than ${most} tiles`);
  };

  let number = 0;
  for await (const row of database.rows(table)) {
    const lengths: number[] = [];
    const values = await row.near(lengths);
    const bytes = values[dataAt];
    const length = lengths[dataAt] ?? 0;
    const n = number++;
    if (n >= ROWS(most)) tooMany();
    const id = tiles ? undefined : idIn(values);
    if (!(bytes instanceof Uint8Array) || !length || (!tiles && id === undefined)) {
      skip(n);
      continue;
    }
    if (length > LARGEST) throw new NotTiles("one of its tiles is too large");
    // the first bytes of each are in its row's own page
    if (packed === undefined) {
      packed = isPacked(bytes);
      kind = packed ? KINDS[0] : kindOf(bytes);
    } else if (packed !== isPacked(bytes)) throw new NotTiles("only some of its tiles are packed");
    let offset = total;
    const same =
      !tiles && length <= 256 && bytes.length >= length
        ? String.fromCharCode(...bytes.subarray(0, length))
        : undefined;
    const before = same === undefined ? undefined : small.get(same);
    if (before !== undefined) {
      offset = before;
      skip(n);
    } else {
      if (same !== undefined && small.size < 10_000) small.set(same, offset);
      total += length;
    }
    if (tiles) {
      const ref = byAt < 0 ? row.id : refOf(values[byAt]);
      if (ref === undefined) throw new NotTiles("its tiles have no numbers");
      pieces.add(ref, 1, offset, length);
    } else found.add(id as number, 1, offset, length);
    if (pieces.count > most || found.count > most) tooMany();
  }

  if (tiles) {
    const piece = sorted(pieces);
    const refAt = database.order(places).indexOf(tiles.by);
    for await (const row of database.rows(places)) {
      const values = await row.all();
      const ref = tiles.by === places.numbered ? row.id : refOf(values[refAt]);
      const id = idIn(values);
      const i = ref === undefined || id === undefined ? -1 : piece(ref);
      if (i < 0) continue;
      found.add(id as number, 1, pieces.offsets[i] as number, pieces.lengths[i] as number);
      if (found.count > most) tooMany();
    }
  }
  if (!found.count || !kind) throw new NotTiles("it has no tiles");

  pieces.clear();
  const entries = new Tiles();
  const inOrder = orderOf(found);
  let count = 0;
  for (const i of inOrder) {
    const [id, offset, length] = [found.ids[i], found.offsets[i], found.lengths[i]] as [
      ...[number, number, number],
    ];
    const last = entries.count - 1;
    const end = last < 0 ? -1 : (entries.ids[last] as number) + (entries.runs[last] as number);
    // a place that is there twice is the first one's
    if (id < end) continue;
    count++;
    if (id === end && entries.offsets[last] === offset) (entries.runs[last] as number) += 1;
    else entries.add(id, 1, offset, length);
  }

  found.clear();

  const head = headOf(said);
  const json = jsonIn(said);
  const zooms = zoomsOf(entries);
  const front = await frontOf({
    ...{ found: entries, places: entries.offsets, size: total, tiles: count },
    pieces: new Set(entries.offsets.subarray(0, entries.count)).size,
    metadata: await pack(
      new TextEncoder().encode(
        JSON.stringify({
          ...json,
          ...Object.fromEntries([...said].filter(([name]) => name !== "json")),
          format: kind.name,
        }),
      ),
    ),
    ...{ packed: packed ? 2 : 1, kind: kind.number, zooms, box: head.box },
  });

  return {
    tiles: count,
    size: front.length + total,
    async *bytes() {
      yield front;
      let [number, written] = [0, 0];
      let parts: Uint8Array[] = [];
      let waiting = 0;
      for await (const row of database.rows(table)) {
        const n = number++;
        if ((skipped[n >> 3] as number) & (1 << (n & 7))) continue;
        const bytes = (await row.all())[dataAt] as Uint8Array;
        parts.push(bytes);
        waiting += bytes.length;
        written += bytes.length;
        if (waiting < 2 ** 20) continue;
        yield joined(parts, waiting);
        parts = [];
        waiting = 0;
      }
      if (waiting) yield joined(parts, waiting);
      if (written !== total) throw new NotTiles("it changed while it was read");
    },
  };
}

function joined(parts: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
/** The numbers of the rows of `its`, by their ids; the first of two that are the same comes first. */
function orderOf({ ids, count }: Tiles): Uint32Array {
  const order = new Uint32Array(count);
  let sorted = true;
  for (let i = 0; i < count; i++) {
    order[i] = i;
    if (i && (ids[i] as number) < (ids[i - 1] as number)) sorted = false;
  }
  return sorted ? order : order.sort((a, b) => (ids[a] as number) - (ids[b] as number) || a - b);
}
/** Which row has an id; -1 for none. */
function sorted(its: Tiles): (id: number) => number {
  const order = orderOf(its);
  const idAt = (i: number) => its.ids[order[i] as number] as number;
  for (let i = 1; i < order.length; i++)
    if (idAt(i) === idAt(i - 1)) throw new NotTiles("two of its tiles have one number");
  return (id) => {
    let [low, high] = [0, order.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (idAt(middle) < id) low = middle + 1;
      else high = middle;
    }
    return low < order.length && idAt(low) === id ? (order[low] as number) : -1;
  };
}
/** The zooms of the first and the last tile. */
function zoomsOf({ ids, count }: Tiles): [number, number] {
  const zoomOf = (id: number) => {
    let z = 0;
    for (let all = 1; id >= all; z++) all += 4 ** (z + 1);
    return z;
  };
  return [zoomOf(ids[0] as number), zoomOf(ids[count - 1] as number)];
}
