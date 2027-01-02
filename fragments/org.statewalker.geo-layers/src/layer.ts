// A layer in its instance of the server part: the file's tables and tiles
// (@statewalker/geo.shape-tiles), what its shapes say, which of them lie where, and changes of them.

import {
  type Answer,
  back,
  boxOfEdges,
  type Changed,
  type Edges,
  edgesIn,
  FINE,
  featureOf,
  type Its,
  LONG,
  ShapeTables,
  SIDE,
  seenOf,
  WORLD,
} from "@statewalker/geo.shape-tiles";
import {
  type Changes,
  type Description,
  type Field,
  type Found,
  type GeoBox,
  MAX_LOOKED,
  type Query,
  type Values,
} from "./api.js";
import { edgesAround, edgesOfBox, metersTo, placeAt, touches } from "./places.js";

/** With more shapes than these, the properties of one in so many are looked up. */
const LOOKED = 100_000;
const FIELDS = 200;
/** The values of a property that are told of. */
const MOST = 12;
/** What is longer is told without its properties or its geometry, in characters. */
const TOLD = 20_000;
const LONG_PROPERTIES = 4000;
const ROWS = 20;

/** Why something was not done, as its command says it. */
export class Refused extends Error {
  constructor(
    readonly code: "too-many" | "no-shape" | "bad-shape",
    readonly data: Record<string, string | number>,
  ) {
    super(code);
  }
}

/** Edges that lie over the square's edge, on it. */
const on = ({ x, y, r, b }: Edges): Edges => {
  const at = (v: number) => Math.max(0, Math.min(SIDE * FINE - 1, v));
  return { x: at(x), y: at(y), r: at(r), b: at(b) };
};
export function geoBox({ x, y, r, b }: Edges): GeoBox {
  const [w, n] = back(WORLD, x, y);
  const [e, s] = back(WORLD, r, b);
  return [w, s, e, n];
}
/** A text as LIKE looks for it, whatever it holds. */
const path = (property: string) => {
  // no name of a property can hold it in an address of SQLite's
  if (property.includes('"')) return '$.properties.""';
  return `$.properties."${property}"`;
};
const value = (v: string | number | boolean) => (typeof v === "boolean" ? Number(v) : v);

export class Layer extends ShapeTables {
  constructor(ctx: Its) {
    super(ctx, { world: true });
  }

  /** What was looked up, until a shape changes. */
  #known: { edits: number; fields?: Field[]; kinds?: number[]; values: Map<string, Values> } = {
    edits: -1,
    values: new Map(),
  };
  #now() {
    if (this.#known.edits !== this.edits) this.#known = { edits: this.edits, values: new Map() };
    return this.#known;
  }
  get #part(): number {
    return Math.max(1, Math.ceil(this.count.count / LOOKED));
  }

  /** How many points, lines and areas there are. */
  get kinds(): { points: number; lines: number; areas: number } {
    const known = this.#now();
    if (!known.kinds) {
      known.kinds = [0, 0, 0];
      for (const { form, n } of this.sql("SELECT form, count(*) AS n FROM shapes GROUP BY form"))
        known.kinds[form as number] = n as number;
    }
    const [points = 0, lines = 0, areas = 0] = known.kinds;
    return { points, lines, areas };
  }
  get where(): GeoBox | undefined {
    return this.box && geoBox(edgesIn(this.box));
  }

  #fields(): Field[] {
    const known = this.#now();
    if (known.fields) return known.fields;
    const rows = this.sql(
      `SELECT j.key AS name, j.type AS type, count(*) AS count, min(j.value) AS min, max(j.value) AS max
       FROM features f, json_each(f.text, '$.properties') j
       WHERE f.id % ? = 0 AND json_type(f.text, '$.properties') = 'object' AND j.type <> 'null'
       GROUP BY j.key, j.type ORDER BY min(f.id * 1000 + j.id) LIMIT ?`,
      this.#part,
      4 * FIELDS,
    );
    const KINDS: Record<string, Field["type"]> = {
      ...{ integer: "number", real: "number", text: "text", true: "yes/no", false: "yes/no" },
      ...{ object: "other", array: "other" },
    };
    const fields = new Map<string, Field>();
    for (const row of rows) {
      const { name, count } = row as { name: string; count: number };
      const type = KINDS[row.type as string] ?? "other";
      const [min, max] = type === "number" ? [Number(row.min), Number(row.max)] : [];
      const had = fields.get(name);
      if (!had) {
        fields.set(name, {
          ...{ name, type, count },
          ...(min !== undefined && max !== undefined && { min, max }),
        });
        continue;
      }
      had.count += count;
      if (had.type !== type) had.type = "mixed";
      if (min === undefined || max === undefined) continue;
      had.min = Math.min(had.min ?? min, min);
      had.max = Math.max(had.max ?? max, max);
    }
    known.fields = [...fields.values()].slice(0, FIELDS);
    return known.fields;
  }
  #values(property: string): Values {
    const known = this.#now();
    const had = known.values.get(property);
    if (had) return had;
    const its = `SELECT json_extract(text, ?) AS v, json_type(text, ?) AS t FROM features WHERE id % ? = 0`;
    const of = [path(property), path(property), this.#part];
    const plain = "t IN ('integer', 'real', 'text', 'true', 'false')";
    const most = this.sql(
      `SELECT v, t, count(*) AS n FROM (${its}) WHERE ${plain} GROUP BY v, t ORDER BY n DESC, v LIMIT ?`,
      ...of,
      MOST,
    ).map(({ v, t, n }) => ({
      value: (t === "true" || t === "false" ? t === "true" : v) as string | number | boolean,
      count: n as number,
    }));
    const [all] = this.sql(`SELECT count(DISTINCT v) AS n FROM (${its}) WHERE ${plain}`, ...of);
    const steps = this.sql(
      `SELECT min(v) AS v FROM
         (SELECT v, ntile(5) OVER (ORDER BY v) AS q FROM (${its}) WHERE t IN ('integer', 'real'))
       GROUP BY q ORDER BY q`,
      ...of,
    ).map(({ v }) => v as number);
    const values = { property, different: all?.n as number, most, steps: [...new Set(steps)] };
    known.values.set(property, values);
    return values;
  }
  describe(property?: string): Omit<Description, "file"> {
    const { where } = this;
    return {
      count: this.count.count,
      ...this.kinds,
      ...(where && { box: where }),
      fields: this.#fields(),
      ...(this.#part > 1 && { part: this.#part }),
      ...(property !== undefined && { values: this.#values(property) }),
    };
  }

  // ---- finding -----------------------------------------------------------------------------------

  /** Those that are where `query` says, with how far they are; undefined when it says no place. */
  #placed({ box, near }: Query): Map<number, number> | undefined {
    if (!box && !near) return undefined;
    const within = box && on(edgesOfBox(box as GeoBox));
    const around = near && on(edgesAround(near.at, near.meters));
    const look = (around ?? within) as Edges;
    const rows = this.in(boxOfEdges(look), MAX_LOOKED + 1);
    if (rows.length > MAX_LOOKED) throw new Refused("too-many", { max: MAX_LOOKED });
    const from = near && placeAt(near.at);
    const out = new Map<number, number>();
    for (const row of rows) {
      const { shape } = seenOf(row);
      if (within && !touches(shape, within)) continue;
      const far = from ? metersTo(shape, from) : 0;
      if (near && far > near.meters) continue;
      out.set(row.id, far);
    }
    return out;
  }

  find(query: Query): { total: number; shapes: Found[] } {
    const { ids, where = [], text, geometry, from = 0, rows = ROWS } = query;
    const placed = this.#placed(query);
    const wanted = ids?.map(Number).filter((id) => Number.isSafeInteger(id));
    const which = placed ? [...placed.keys()].filter((id) => wanted?.includes(id) ?? true) : wanted;
    // all values in one: a Durable Object binds a hundred to a statement
    const conditions = ["?1 IS NOT NULL"];
    const values: unknown[] = [];
    const at = (v: unknown) => `json_extract(?1, '$[${values.push(v) - 1}]')`;
    if (which)
      conditions.push(`s.id IN (SELECT value FROM json_each(?1, '$[${values.push(which) - 1}]'))`);
    for (const { property, is, min, max } of where) {
      const its = at(path(property));
      if (is !== undefined) conditions.push(`json_extract(f.text, ${its}) = ${at(value(is))}`);
      const number = `json_type(f.text, ${its}) IN ('integer', 'real') AND json_extract(f.text, ${its})`;
      if (min !== undefined) conditions.push(`${number} >= ${at(min)}`);
      if (max !== undefined) conditions.push(`${number} <= ${at(max)}`);
    }
    if (text)
      // not LIKE: a Durable Object takes patterns of 50 bytes
      conditions.push(
        `EXISTS (SELECT 1 FROM json_tree(f.text, '$.properties') j
         WHERE j.atom IS NOT NULL AND instr(lower(j.atom), lower(${at(text)})) > 0)`,
      );
    const all = `FROM shapes s JOIN features f ON f.id = s.id WHERE ${conditions.join(" AND ")}`;
    const asked = JSON.stringify(values);
    let total: number;
    let shown: number[];
    if (placed && query.near) {
      const found = this.sql(`SELECT s.id ${all}`, asked).map(({ id }) => id as number);
      const far = (id: number) => placed.get(id) as number;
      found.sort((a, b) => far(a) - far(b) || a - b);
      total = found.length;
      shown = found.slice(from, from + rows);
    } else {
      const [count] = this.sql(`SELECT count(*) AS n ${all}`, asked);
      total = count?.n as number;
      shown = this.sql(
        `SELECT s.id ${all} ORDER BY s.id LIMIT ?2 OFFSET ?3`,
        asked,
        rows,
        from,
      ).map(({ id }) => id as number);
    }
    const byId = new Map(this.named(shown).map((row) => [row.id, row]));
    const shapes = shown.flatMap((id): Found[] => {
      const row = byId.get(id);
      if (!row) return [];
      const { shape, looks } = seenOf(row);
      const feature = JSON.parse(this.text(id) as string) as {
        properties?: Record<string, unknown> | null;
        geometry: unknown;
      };
      const properties = feature.properties ?? {};
      const long = !ids && JSON.stringify(properties).length > LONG_PROPERTIES;
      const wide = geometry && JSON.stringify(feature.geometry).length > TOLD && shown.length > 1;
      const point = row.x === row.r && row.y === row.b;
      return [
        {
          id: String(id),
          kind: shape.form,
          ...(looks.name && { name: looks.name }),
          at: back(WORLD, (row.x + row.r) / 2, (row.y + row.b) / 2),
          ...(!point && { box: geoBox(row) }),
          ...(query.near && { distance: Math.round((placed?.get(id) as number) * 10) / 10 }),
          ...(!long && { properties: properties as never }),
          ...(geometry && !wide && { geometry: feature.geometry as never }),
          ...((long || wide) && { cut: true }),
        },
      ];
    });
    return { total, shapes };
  }

  // ---- changes -----------------------------------------------------------------------------------

  /** Makes `changes`, all or none, as one change of `who`. */
  edit(who: string, { put = [], remove = [] }: Changes): { ids: string[]; answer: Answer } {
    const now = new Map<number, string | null>();
    const textOf = (id: string) => {
      const number = Number(id);
      const text = now.has(number) ? now.get(number) : this.text(number);
      if (text === null || text === undefined) throw new Refused("no-shape", { id });
      return text;
    };
    // all is checked before anything is written
    const made: { id?: number; text: string }[] = [];
    for (const [i, { id, geometry, properties }] of put.entries()) {
      const bad = (reason: string) => new Refused("bad-shape", { number: i + 1, reason });
      const feature = id === undefined ? { type: "Feature" } : JSON.parse(textOf(id));
      if (id === undefined && !geometry) throw bad("a new one needs a geometry");
      const its = { ...feature.properties, ...properties };
      for (const [key, value] of Object.entries(its)) if (value === null) delete its[key];
      const text = JSON.stringify({
        ...feature,
        properties: its,
        geometry: geometry ?? feature.geometry,
      });
      if (text.length > LONG) throw bad("it is too long");
      try {
        if (geometry && !featureOf(text, WORLD).shape)
          throw new Error("only points, lines and polygons can be shown, one or several of a kind");
      } catch (e) {
        throw bad(e instanceof Error ? e.message : String(e));
      }
      if (id === undefined) made.push({ text });
      else {
        now.set(Number(id), text);
        made.push({ id: Number(id), text });
      }
    }
    for (const id of remove) {
      textOf(id);
      now.set(Number(id), null);
    }
    return this.whole(() => {
      const rows: Changed[] = [...now].map(([id, after]) => ({ id, before: this.text(id), after }));
      const ids = made.map(({ id, text }) => {
        if (id !== undefined) return String(id);
        const own = this.next();
        rows.push({ id: own, before: null, after: text });
        return String(own);
      });
      return { ids, answer: this.change(who, rows) };
    });
  }
}
