// A map as its file holds it: JSON that a person may write by hand. What nobody here knows stays in it.

import {
  type Change,
  type Layer,
  LOOKS,
  MAX_LAYERS,
  MAX_PLACES,
  MAX_TILT,
  MAX_ZOOM,
  type MapContent,
  type Place,
  RELIEFS,
  TILT,
} from "./api.js";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const isAt = (v: unknown): v is [number, number] =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every(Number.isFinite) &&
  Math.abs(v[0]) <= 540 &&
  Math.abs(v[1]) <= 90;

/** What an empty file shows: the world. */
export const EMPTY: MapContent = {
  center: [10, 30],
  zoom: 1,
  look: "auto",
  relief: "off",
  places: [],
  layers: [],
};

export interface MapFile {
  /** As the file has it. */
  json: Json;
  map: MapContent;
}

/** What `text` holds, or why it is no map. */
export function parsed(text: string): MapFile | { reason: string } {
  let json: unknown;
  try {
    json = text.trim() ? JSON.parse(text) : { map: 1 };
  } catch (e) {
    return { reason: (e as Error).message };
  }
  if (!isObject(json)) return { reason: "it holds no JSON object" };
  if (json.map !== undefined && json.map !== 1) return { reason: '"map" is not 1' };
  const { title, center, zoom, look, relief, pitch, bearing, places = [], layers = [] } = json;
  if (!Array.isArray(places)) return { reason: '"places" is no list' };
  if (places.length > MAX_PLACES) return { reason: `it has more than ${MAX_PLACES} places` };
  if (!Array.isArray(layers)) return { reason: '"layers" is no list' };
  if (layers.length > MAX_LAYERS) return { reason: `it has more than ${MAX_LAYERS} layers` };
  // one written by hand needs no id: its number is one, as long as no other has that
  const ids = (seen: Set<string>) => (its: Json, i: number) => {
    let id = typeof its.id === "string" && its.id ? its.id : String(i + 1);
    while (seen.has(id)) id += "'";
    seen.add(id);
    return id;
  };
  const texts = <K extends string>(its: Json, keys: readonly K[]) =>
    Object.fromEntries(
      keys.flatMap((key) => (typeof its[key] === "string" && its[key] ? [[key, its[key]]] : [])),
    ) as Partial<Record<K, string>>;
  const map: MapContent = {
    ...(typeof title === "string" && title && { title }),
    center: isAt(center) ? center : EMPTY.center,
    zoom: typeof zoom === "number" && zoom >= 0 ? Math.min(MAX_ZOOM, zoom) : EMPTY.zoom,
    look: LOOKS.find((l) => l === look) ?? "auto",
    relief: RELIEFS.find((r) => r === relief) ?? "off",
    ...(typeof pitch === "number" && { pitch: Math.min(MAX_TILT, Math.max(0, pitch)) }),
    ...(typeof bearing === "number" && Math.abs(bearing) <= 360 && { bearing }),
    places: [],
    layers: [],
  };
  const idOf = ids(new Set());
  for (const [i, place] of places.entries()) {
    if (!isObject(place) || !isAt(place.at))
      return { reason: `place ${i + 1} has no "at": [longitude, latitude]` };
    map.places.push({ id: idOf(place, i), at: place.at, ...texts(place, FIELDS) });
  }
  const layerId = ids(new Set());
  for (const [i, layer] of layers.entries()) {
    if (!isObject(layer) || typeof layer.file !== "string" || !layer.file)
      return { reason: `layer ${i + 1} has no "file"` };
    const { opacity } = layer;
    map.layers.push({
      id: layerId(layer, i),
      file: layer.file,
      ...texts(layer, ["name", "color", "by"]),
      ...(typeof opacity === "number" && opacity >= 0 && opacity <= 1 && { opacity }),
      ...(layer.hidden === true && { hidden: true }),
      ...paramsOf(layer.params),
    });
  }
  return { json, map };
}

function paramsOf(params: unknown): Pick<Layer, "params"> {
  if (!isObject(params)) return {};
  const plain = Object.entries(params).filter(([, v]) =>
    ["string", "number", "boolean"].includes(typeof v),
  );
  return plain.length ? { params: Object.fromEntries(plain) as Layer["params"] } : {};
}

const KEYS = ["title", "center", "zoom", "look", "relief", "pitch", "bearing"] as const;
/** What is so when a file says nothing of it. */
const USUAL = { relief: "off", pitch: TILT, bearing: 0 };
const FIELDS = ["name", "text", "color"] as const;

export const newId = () => crypto.randomUUID().slice(0, 8);

export type Impossible = "no-at" | "too-many" | "no-file" | "too-many-layers";
/** `change` made in `file`, or why it can't be. Its `undo` takes it back. */
export function changed(
  { json, map }: MapFile,
  change: Omit<Change, "area">,
): { file: MapFile; ids: string[]; layers: string[]; undo: Change } | Impossible {
  const next: Json = { map: 1, ...json };
  const undo: Change = {};
  for (const key of KEYS) {
    const value = change[key];
    if (value === undefined) continue;
    Object.assign(undo, { [key]: map[key] ?? USUAL[key as keyof typeof USUAL] ?? "" });
    if (value === "" || value === USUAL[key as keyof typeof USUAL]) delete next[key];
    else next[key] = value;
  }
  const ids: string[] = [];
  if (change.put || change.remove) {
    const written = (json.places ?? []) as Json[];
    // what the file says of each beside what is known here stays
    const places = map.places.map((place, i): Json => ({ ...written[i], id: place.id }));
    const back: NonNullable<Change["put"]> = [];
    const made: string[] = [];
    for (const { id = newId(), ...put } of change.put ?? []) {
      const was = places.find((p) => p.id === id);
      const before = map.places.find((p) => p.id === id);
      if (before) back.push({ id, at: before.at, ...fields(before, put) });
      else if (!was) made.push(id);
      if (!was && !put.at) return "no-at";
      const place = was ?? { id };
      for (const [key, value] of Object.entries(put))
        if (value === "") delete place[key];
        else if (value !== undefined) place[key] = value;
      if (!was) places.push(place);
      ids.push(id);
    }
    const gone = new Set(change.remove);
    for (const place of map.places) if (gone.has(place.id)) back.push(place);
    if (back.length) undo.put = back;
    if (made.length) undo.remove = made;
    next.places = places.filter((p) => !gone.has(p.id as string));
    if ((next.places as Json[]).length > MAX_PLACES) return "too-many";
  }
  const layers = layered({ json, map }, change, undo);
  if (typeof layers === "string") return layers;
  if (layers) next.layers = layers.all;
  const file = parsed(JSON.stringify(next)) as MapFile;
  return { file, ids, layers: layers?.ids ?? [], undo };
}
/** The layers after `change`, and what takes it back put into `undo`; nothing when it is about none. */
function layered(
  { json, map }: MapFile,
  { layers: puts, removeLayers }: Change,
  undo: Change,
): { all: Json[]; ids: string[] } | undefined | "no-file" | "too-many-layers" {
  if (!puts && !removeLayers) return undefined;
  const written = (json.layers ?? []) as Json[];
  const all = map.layers.map((layer, i): Json => ({ ...written[i], id: layer.id }));
  const back: NonNullable<Change["layers"]> = [];
  const made: string[] = [];
  const ids: string[] = [];
  for (const { id = newId(), index, ...put } of puts ?? []) {
    const was = all.find((layer) => layer.id === id);
    const before = map.layers.find((layer) => layer.id === id);
    if (!was && !put.file) return "no-file";
    if (before)
      back.push({
        id,
        ...Object.fromEntries(
          Object.keys(put).map((key) => [
            key,
            before[key as keyof Layer] ??
              ({ hidden: false, opacity: 1, params: {} } as Json)[key] ??
              "",
          ]),
        ),
        ...(index !== undefined && { index: map.layers.indexOf(before) }),
      });
    else if (!was) made.push(id);
    const layer = was ?? { id };
    const none = (value: unknown) =>
      value === "" || value === false || (isObject(value) && !Object.keys(value).length);
    for (const [key, value] of Object.entries(put))
      if (none(value)) delete layer[key];
      else if (value !== undefined) layer[key] = value;
    if (index !== undefined && was) all.splice(all.indexOf(was), 1);
    if (!was || index !== undefined) all.splice(index ?? all.length, 0, layer);
    ids.push(id);
  }
  const gone = new Set(removeLayers);
  for (const [index, layer] of map.layers.entries())
    if (gone.has(layer.id)) back.push({ ...layer, index });
  if (back.length) undo.layers = back;
  if (made.length) undo.removeLayers = made;
  const left = all.filter((layer) => !gone.has(layer.id as string));
  return left.length > MAX_LAYERS ? "too-many-layers" : { all: left, ids };
}

/** What `put` would change of `before`, as it was. */
const fields = (before: Place, put: object) =>
  Object.fromEntries(FIELDS.flatMap((key) => (key in put ? [[key, before[key] ?? ""]] : [])));

/** The file's text: a place and a layer a line, so that two changes of two of them are changes of two
 * lines. */
export function written({ json }: MapFile): string {
  const { places = [], layers = [], ...rest } = json as Json & Record<string, unknown[]>;
  const head = Object.entries({ map: 1, ...rest }).map(
    ([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  const list = (name: string, its: unknown[]) =>
    `  "${name}": ${
      its.length ? `[\n${its.map((v) => `    ${JSON.stringify(v)}`).join(",\n")}\n  ]` : "[]"
    }`;
  const all = [...head, ...(layers.length ? [list("layers", layers)] : []), list("places", places)];
  return `{\n${all.join(",\n")}\n}\n`;
}

/** The address of a layer's file, which the map at `uri` names; undefined for one that is none. */
export function uriOf(uri: string, file: string): string | undefined {
  if (/^[a-z][\w+.-]*:/i.test(file)) return file.startsWith("resource://") ? file : undefined;
  const [, root = "", path = ""] = /^(resource:\/\/[^/]+)(\/.*)$/.exec(uri) ?? [];
  const parts = file.startsWith("/") ? [] : path.split("/").slice(1, -1);
  for (const part of file.split("/")) {
    if (part === "" || part === ".") continue;
    // above the project there is nothing
    if (part === ".." && !parts.length) return undefined;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return root && parts.length ? `${root}/${parts.join("/")}` : undefined;
}
/** How the map at `uri` names a file: by its path from there, in the same project. */
export function fileFrom(uri: string, file: string): string {
  const [from, to] = [uri.split("/").slice(0, -1), file.split("/")];
  if (!file.startsWith("resource://") || from[2] !== to[2]) return file;
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same++;
  return [...from.slice(same).map(() => ".."), ...to.slice(same)].join("/");
}

/** Where a page of a middling size looks to see all of `box` (west, south, east, north). */
export function lookAt([w, s, e, n]: readonly [number, number, number, number]): {
  center: [number, number];
  zoom: number;
} {
  const y = (lat: number) => {
    const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
    return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  };
  const [top, bottom] = [y(n), y(s)];
  const middle = Math.PI * (1 - (top + bottom));
  const zoom = Math.log2(
    Math.min(700 / 512 / Math.max(1e-6, (e - w) / 360), 450 / 512 / Math.max(1e-6, bottom - top)),
  );
  const round = (v: number, by: number) => Math.round(v * by) / by;
  return {
    center: [round((w + e) / 2, 1e4), round((Math.atan(Math.sinh(middle)) * 180) / Math.PI, 1e4)],
    zoom: round(Math.max(0, Math.min(MAX_ZOOM, zoom)), 100),
  };
}
