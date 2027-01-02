// GeoJSON: a file read piece by piece, each of its features as a shape on the square, and a
// changed shape as the feature it came from.

import { FINE, type Form, type Ring, type Shape, WIDE } from "./rings.js";
import { SIDE } from "./square.js";

/** What a shape looks like, as far as the file says it (simplestyle): widths are in pixels. */
export interface Looks {
  fill?: string;
  stroke?: string;
  width?: number;
  opacity?: number;
  name?: string;
}
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

// ---- the file, piece by piece -------------------------------------------------------------------

/** The file is none that can be shown. */
export class Unread extends Error {
  constructor(
    readonly line: number,
    reason: string,
  ) {
    super(reason);
  }
}
/** The most bytes of one feature, and of what stands around them all: an instance takes no longer row. */
const LONGEST = 1_900_000;
const QUOTE = 34;
const BACK = 92;
const [OPEN, CLOSE, LIST, END, LINE] = [123, 125, 91, 93, 10];

/** Takes the bytes of a file as they come, and gives the text of each feature once it is whole. */
export class Features {
  /** What stands before the features, and after them. */
  head = "";
  tail = "";
  /** The line that is being read. */
  line = 1;
  #depth = 0;
  #quoted = false;
  #escaped = false;
  /** The last text at the top level: the name of what follows it. */
  #name: number[] = [];
  #where: "head" | "features" | "tail" = "head";
  /** The bytes of what is being read that came before. */
  #parts: Uint8Array[] = [];
  #held = 0;
  // letters that are not understood would be lost when the file is written again
  #text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

  #taken(bytes: Uint8Array): string {
    this.#holds(bytes.length);
    try {
      return (
        this.#parts.map((p) => this.#text.decode(p, { stream: true })).join("") +
        this.#text.decode(bytes)
      );
    } catch {
      throw new Unread(this.line, "its text is not in UTF-8");
    } finally {
      this.#parts = [];
      this.#held = 0;
    }
  }
  /** So many bytes more are kept until what they belong to is whole. */
  #holds(more: number): void {
    this.#held += more;
    if (this.#held > LONGEST)
      throw new Unread(this.line, "one shape, or the text around all of them, is over 1.9 MB");
  }

  *push(bytes: Uint8Array): Generator<string> {
    let from = 0;
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i] as number;
      if (c === LINE) this.line++;
      if (this.#quoted) {
        if (this.#escaped) this.#escaped = false;
        else if (c === BACK) this.#escaped = true;
        else if (c === QUOTE) this.#quoted = false;
        else if (this.#depth === 1 && this.#name.length < 20) this.#name.push(c);
        continue;
      }
      if (c === QUOTE) {
        this.#quoted = true;
        if (this.#depth === 1) this.#name = [];
      } else if (c === OPEN || c === LIST) {
        this.#depth++;
        if (this.#where === "head" && this.#depth === 2 && c === LIST) {
          if (String.fromCharCode(...this.#name) !== "features") continue;
          this.head = this.#taken(bytes.subarray(from, i + 1));
          this.#where = "features";
        } else if (this.#where === "features" && this.#depth === 3) from = i;
      } else if (c === CLOSE || c === END) {
        this.#depth--;
        if (this.#where !== "features") continue;
        if (this.#depth === 2) yield this.#taken(bytes.subarray(from, i + 1));
        else if (this.#depth === 1) {
          this.#where = "tail";
          from = i;
        }
      }
    }
    // between two features there is nothing to keep
    if (this.#where !== "features" || this.#depth > 2) {
      this.#holds(bytes.length - from);
      this.#parts.push(bytes.slice(from));
    }
  }

  /** The file is over. One without a list of features is one feature, or its geometry alone. */
  *end(): Generator<string> {
    const rest = this.#taken(new Uint8Array());
    if (this.#depth !== 0 || this.#quoted) throw new Unread(this.line, "the file ends too early");
    if (this.#where === "tail") {
      this.tail = rest;
      return;
    }
    [this.head, this.tail] = [HEAD, TAIL];
    if (!rest.trim()) return;
    const all = parsed(rest, 1);
    if (all.type === "FeatureCollection") return;
    if (all.type !== "Feature" && !("coordinates" in all) && !("geometries" in all))
      throw new Unread(1, "it is no GeoJSON");
    yield all.type === "Feature"
      ? rest.trim()
      : JSON.stringify({ type: "Feature", properties: {}, geometry: all });
  }
}
export const HEAD = '{"type":"FeatureCollection","features":[';
export const TAIL = "]}";

function parsed(text: string, line: number): Json {
  try {
    const value = JSON.parse(text);
    if (isObject(value)) return value;
  } catch (e) {
    throw new Unread(line, e instanceof Error ? e.message : String(e));
  }
  throw new Unread(line, "a feature is an object");
}

// ---- where a file's places are on the square ----------------------------------------------------

/** Degrees are laid flat as on the maps of the web, around the file's first place, where a unit is
 * `step` meters. A file whose numbers are no degrees is flat already: a unit is `step` of them. */
export interface Projection {
  flat: boolean;
  x: number;
  y: number;
  /** Units in the width of the world, or in one of the file's numbers. */
  k: number;
  step: number;
  /** All the world is on the square, and what is beyond its edge on that edge. */
  world?: true;
}
/** Some place is too far from the first one for units of this size. */
export class TooFar extends Error {}

const EARTH = 40_075_016.69;
const HIGHEST = 85.05112878;
const down = (lat: number) => {
  const s = Math.sin((Math.max(-HIGHEST, Math.min(HIGHEST, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

export function projectionAt([x = 0, y = 0]: readonly number[], step: number): Projection {
  if (Math.abs(x) > 180 || Math.abs(y) > 90) return { flat: true, x, y, k: 1 / step, step };
  const k = (EARTH * Math.cos((Math.min(80, Math.abs(y)) * Math.PI) / 180)) / step;
  return { flat: false, x: x / 360, y: down(y), k, step };
}
/** As the maps of the web are laid: a tile of the square is the one they have there. */
export const WORLD: Projection = { flat: false, x: 0, y: 0.5, k: SIDE, step: 1, world: true };

/** Where a place is on the square, in parts. */
export function there(
  p: Projection,
  [x = Number.NaN, y = Number.NaN]: readonly number[],
): [number, number] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("a place is two numbers");
  if (p.world && (Math.abs(x) > 360 || Math.abs(y) > 90))
    throw new Error("its places are no longitudes and latitudes (WGS 84)");
  const [u, v] = p.flat ? [x - p.x, p.y - y] : [x / 360 - p.x, down(y) - p.y];
  const at: [number, number] = [
    Math.round((u * p.k + SIDE / 2) * FINE),
    Math.round((v * p.k + SIDE / 2) * FINE),
  ];
  if (p.world) {
    const on = (n: number) => Math.max(0, Math.min(WIDE - 1, n));
    return [on(at[0]), on(at[1])];
  }
  // a shape can be moved to the edge still
  if (!at.every((n) => n >= 0 && n < SIDE * FINE)) throw new TooFar();
  return at;
}
/** And back. */
export function back(p: Projection, x: number, y: number): [number, number] {
  const [u, v] = [(x / FINE - SIDE / 2) / p.k, (y / FINE - SIDE / 2) / p.k];
  if (p.flat) {
    const digits = Math.max(0, Math.ceil(Math.log10(FINE * p.k)));
    return [Number((p.x + u).toFixed(digits)), Number((p.y - v).toFixed(digits))];
  }
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * (v + p.y)))) * 180) / Math.PI;
  return [Number(((u + p.x) * 360).toFixed(7)), Number(lat.toFixed(7))];
}

// ---- a feature as a shape, and back --------------------------------------------------------------

/** The first place that a feature names. */
export function placeIn(feature: string, line = 1): number[] | undefined {
  const { geometry } = parsed(feature, line);
  let at: unknown = isObject(geometry) ? geometry : undefined;
  while (isObject(at)) at = at.coordinates ?? (at.geometries as unknown[] | undefined)?.[0];
  while (Array.isArray(at) && Array.isArray(at[0])) at = at[0];
  return Array.isArray(at) && at.length > 1 ? (at as number[]) : undefined;
}

type Places = number[][];
function shapeOf(geometry: unknown, p: Projection): Shape | undefined {
  if (!isObject(geometry)) return undefined;
  const all = geometry.coordinates as never;
  const line = (places: Places, hole?: boolean): Ring => ({
    at: places.flatMap((place) => there(p, place)),
    ...(hole && { hole }),
  });
  const area = (rings: Places[]) =>
    rings
      .filter((ring) => ring.length > 3)
      // the last place is the first one again
      .map((ring, i) => line(ring.slice(0, -1), i > 0));
  const shape = (form: Form, rings: Ring[]) =>
    rings.length && rings.every((r) => r.at.length) ? { form, rings } : undefined;
  switch (geometry.type) {
    case "Point":
      return shape("point", [line([all])]);
    case "MultiPoint":
      // a drawing's point is one: there they stay in the file, and are not shown
      return (
        p.world &&
        shape(
          "point",
          (all as Places).map((place) => line([place])),
        )
      );
    case "LineString":
      return shape("line", [line(all)]);
    case "MultiLineString":
      return shape(
        "line",
        (all as Places[]).map((l) => line(l)),
      );
    case "Polygon":
      return shape("area", area(all));
    case "MultiPolygon":
      return shape("area", (all as Places[][]).flatMap(area));
    default:
      // several geometries in one: they stay in the file, and are not shown
      return undefined;
  }
}
function geometryOf({ form, rings }: Shape, p: Projection): Json {
  const line = ({ at }: Ring): Places => {
    const out: Places = [];
    for (let i = 0; i < at.length; i += 2) out.push(back(p, at[i] as number, at[i + 1] as number));
    return out;
  };
  if (form === "point")
    return rings.length === 1
      ? { type: "Point", coordinates: line(rings[0] as Ring)[0] }
      : { type: "MultiPoint", coordinates: rings.map((ring) => line(ring)[0]) };
  if (form === "line")
    return rings.length === 1
      ? { type: "LineString", coordinates: line(rings[0] as Ring) }
      : { type: "MultiLineString", coordinates: rings.map(line) };
  const areas: Places[][] = [];
  for (const ring of rings) {
    const places = line(ring);
    // around an area to the left, around a hole to the right
    let sum = 0;
    for (const [i, a] of places.entries()) {
      const b = places[(i + 1) % places.length] as number[];
      sum += (a[0] as number) * (b[1] as number) - (b[0] as number) * (a[1] as number);
    }
    if (sum < 0 !== !!ring.hole) places.reverse();
    places.push(places[0] as number[]);
    if (ring.hole) areas.at(-1)?.push(places);
    else areas.push([places]);
  }
  return areas.length === 1
    ? { type: "Polygon", coordinates: areas[0] }
    : { type: "MultiPolygon", coordinates: areas };
}

const NAMES = ["name", "title", "NAME", "Name"];
function looksOf(properties: unknown, form: Form | undefined): Looks {
  const its = isObject(properties) ? properties : {};
  const text = (...keys: string[]) =>
    keys.map((key) => its[key]).find((v): v is string => typeof v === "string" && v.length < 200);
  const number = (key: string) => (Number.isFinite(its[key]) ? (its[key] as number) : undefined);
  const fill = form === "point" ? text("marker-color", "fill") : text("fill");
  const [stroke, name] = [text("stroke"), text(...NAMES)];
  const width = number("stroke-width");
  const opacity = form === "line" ? number("stroke-opacity") : number("fill-opacity");
  return {
    ...(fill && { fill }),
    ...(stroke && { stroke }),
    ...(width !== undefined && width >= 0 && { width }),
    ...(opacity !== undefined && opacity >= 0 && opacity <= 1 && { opacity }),
    ...(name && { name }),
  };
}

export interface Feature {
  /** Undefined for what is not shown. */
  shape?: Shape;
  looks: Looks;
}
export function featureOf(text: string, p: Projection, line = 1): Feature {
  const feature = parsed(text, line);
  try {
    const shape = shapeOf(feature.geometry, p);
    return { looks: looksOf(feature.properties, shape?.form), ...(shape && { shape }) };
  } catch (e) {
    if (e instanceof TooFar) throw e;
    throw new Unread(line, e instanceof Error ? e.message : String(e));
  }
}

export interface Rewritten {
  form: Form;
  looks: Looks;
  /** Absent when it is where it was: its numbers stay as they were written. */
  shape?: Shape | undefined;
  /** It is another one than that whose text is given. */
  other?: boolean;
}
/** The feature `was`, or a new one, with another shape and other looks: all else of it stays. */
export function rewritten(
  was: string | undefined,
  { form, shape, looks, other }: Rewritten,
  p: Projection,
): string {
  const feature = (was ? JSON.parse(was) : { type: "Feature", properties: {} }) as Json;
  if (other) delete feature.id;
  if (shape) feature.geometry = geometryOf(shape, p);
  const its = (isObject(feature.properties) ? { ...feature.properties } : {}) as Json;
  const before = looksOf(its, form);
  const keys = {
    fill: form === "point" ? "marker-color" : "fill",
    stroke: "stroke",
    width: "stroke-width",
    opacity: form === "line" ? "stroke-opacity" : "fill-opacity",
    name: NAMES.find((key) => typeof its[key] === "string") ?? "name",
  } as const;
  for (const key of Object.keys(keys) as (keyof Looks)[]) {
    if (before[key] === looks[key]) continue;
    if (looks[key] === undefined) delete its[keys[key]];
    else its[keys[key]] = looks[key];
  }
  feature.properties = its;
  return JSON.stringify(feature);
}
