// The tiles that were asked for: kept until something in them changes, and told of then.

import { type Box, joined, nameOfTile, type Tile, tilesOver } from "./square.js";

export type Sql = (query: string, ...values: unknown[]) => Record<string, unknown>[];

/** The most of a stored value's text in one statement: a Durable Object takes 2 MB. */
const BATCH = 500_000;
/** So many of the last changes are remembered by the tiles they made wrong. */
const RECENT = 20;
/** And the most tiles that are told of them: with more, all are asked for anew. */
const TOLD = 2000;
/** More places than these that changed are taken as one. */
const PLACES = 50;
/** A row has 2 MB at most. */
const ROW = 1_900_000;

/** A change, by the tiles that it made wrong. */
export interface Wronged {
  rev: number;
  tiles: string[];
}

/** `rows` in groups whose texts are short enough for one statement. */
export function* batches<T>(rows: readonly T[]): Generator<string> {
  let [now, size] = [[] as string[], 0];
  for (const row of rows) {
    const text = JSON.stringify(row);
    if (size && size + text.length > BATCH) {
      yield `[${now.join(",")}]`;
      [now, size] = [[], 0];
    }
    now.push(text);
    size += text.length;
  }
  if (size) yield `[${now.join(",")}]`;
}

const packed = async (bytes: Uint8Array, by: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(by),
    ).arrayBuffer(),
  );

export class Kept {
  /** By zoom: "x/y". */
  #all = new Map<number, Set<string>>();
  #recent: Wronged[] = [];

  constructor(
    readonly sql: Sql,
    /** Where they are. */
    readonly table = "tiles",
  ) {
    sql(
      `CREATE TABLE IF NOT EXISTS ${table} (z INTEGER, x INTEGER, y INTEGER, data BLOB, PRIMARY KEY (z, x, y))`,
    );
    for (const { z, x, y } of sql(`SELECT z, x, y FROM ${table}`)) this.#add({ z, x, y } as never);
  }

  #add({ z, x, y }: Tile): void {
    const its = this.#all.get(z) ?? new Set();
    this.#all.set(z, its);
    its.add(`${x}/${y}`);
  }

  /** Nobody keeps these any more: each is made when it is asked for. */
  gone = false;

  has = ({ z, x, y }: Tile): boolean => !this.gone && !!this.#all.get(z)?.has(`${x}/${y}`);

  /** The last changes, each one later than the one before: a page that has seen the change before
   * the first of them needs only these tiles anew. */
  get recent(): readonly Wronged[] {
    let room = TOLD;
    const from = this.#recent.findLastIndex(({ tiles }) => {
      room -= tiles.length;
      return room < 0;
    });
    return this.#recent.slice(from + 1);
  }
  tell(rev: number, tiles: string[]): void {
    this.#recent = [...this.#recent, { rev, tiles }].slice(-RECENT);
  }

  async get({ z, x, y }: Tile): Promise<Uint8Array | undefined> {
    if (this.gone) return undefined;
    const [had] = this.sql(
      `SELECT data FROM ${this.table} WHERE z = ? AND x = ? AND y = ?`,
      z,
      x,
      y,
    );
    return had && packed(new Uint8Array(had.data as ArrayBuffer), new DecompressionStream("gzip"));
  }

  /** Keeps a tile, if it is `still` right once it is packed: a change may come meanwhile, and nobody
   * would be told that this one is out of date. */
  async put(tile: Tile, bytes: Uint8Array, still: () => boolean): Promise<boolean> {
    const data = await packed(bytes, new CompressionStream("gzip"));
    if (!still()) return false;
    if (data.byteLength > ROW || this.gone) return true;
    const { z, x, y } = tile;
    this.sql(`INSERT OR REPLACE INTO ${this.table} VALUES (?, ?, ?, ?)`, z, x, y, data);
    this.#add(tile);
    return true;
  }

  forget(): void {
    this.sql(`DELETE FROM ${this.table}`);
    this.#all.clear();
    this.#recent = [];
  }
  /** Forgets the tiles that show some of `places`, and says which they were. */
  drop(places: readonly Box[]): string[] {
    const boxes = places.length > PLACES ? [joined(places)] : places;
    const tiles: Tile[] = [];
    for (const box of boxes)
      for (const [z, kept] of this.#all) {
        const { left, right, top, bottom } = tilesOver(box, z);
        const drop = (x: number, y: number) => {
          if (kept.delete(`${x}/${y}`)) tiles.push({ z, x, y });
        };
        if ((right - left + 1) * (bottom - top + 1) <= kept.size) {
          for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) drop(x, y);
        } else
          for (const name of [...kept]) {
            const [x, y] = name.split("/").map(Number) as [number, number];
            if (x >= left && x <= right && y >= top && y <= bottom) drop(x, y);
          }
      }
    for (const batch of batches(tiles.map(({ z, x, y }) => [z, x, y])))
      this.sql(
        `DELETE FROM ${this.table} WHERE (z, x, y) IN
         (SELECT value->>0, value->>1, value->>2 FROM json_each(?))`,
        batch,
      );
    return tiles.map(nameOfTile);
  }
}
