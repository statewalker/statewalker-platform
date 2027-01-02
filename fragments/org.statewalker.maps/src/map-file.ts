// A map as its file holds it: JSON that a person may write by hand. What nobody here knows stays in it.

import { type Change, LOOKS, MAX_PLACES, MAX_ZOOM, type MapContent, type Place } from "./api.js";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const isAt = (v: unknown): v is [number, number] =>
  Array.isArray(v) &&
  v.length === 2 &&
  v.every(Number.isFinite) &&
  Math.abs(v[0]) <= 540 &&
  Math.abs(v[1]) <= 90;

/** What an empty file shows: the world. */
export const EMPTY: MapContent = { center: [10, 30], zoom: 1, look: "auto", places: [] };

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
  const { title, center, zoom, look, places = [] } = json;
  if (!Array.isArray(places)) return { reason: '"places" is no list' };
  if (places.length > MAX_PLACES) return { reason: `it has more than ${MAX_PLACES} places` };
  const seen = new Set<string>();
  const map: MapContent = {
    ...(typeof title === "string" && title && { title }),
    center: isAt(center) ? center : EMPTY.center,
    zoom: typeof zoom === "number" && zoom >= 0 ? Math.min(MAX_ZOOM, zoom) : EMPTY.zoom,
    look: LOOKS.find((l) => l === look) ?? "auto",
    places: [],
  };
  for (const [i, place] of places.entries()) {
    if (!isObject(place) || !isAt(place.at))
      return { reason: `place ${i + 1} has no "at": [longitude, latitude]` };
    // one written by hand needs no id: its number is one, as long as no other has that
    let id = typeof place.id === "string" && place.id ? place.id : String(i + 1);
    while (seen.has(id)) id += "'";
    seen.add(id);
    map.places.push({
      id,
      at: place.at,
      ...Object.fromEntries(
        (["name", "text", "color"] as const).flatMap((key) =>
          typeof place[key] === "string" && place[key] ? [[key, place[key]]] : [],
        ),
      ),
    });
  }
  return { json, map };
}

export const newId = () => crypto.randomUUID().slice(0, 8);

/** `change` made in `file`; "no-at" or "too-many" when it can't be. Its `undo` takes it back. */
export function changed(
  { json, map }: MapFile,
  change: Omit<Change, "area">,
): { file: MapFile; ids: string[]; undo: Change } | "no-at" | "too-many" {
  const next: Json = { map: 1, ...json };
  const undo: Change = {};
  for (const key of ["title", "center", "zoom", "look"] as const) {
    const value = change[key];
    if (value === undefined) continue;
    Object.assign(undo, { [key]: map[key] ?? "" });
    if (value === "") delete next[key];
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
  const file = parsed(JSON.stringify(next)) as MapFile;
  return { file, ids, undo };
}
/** What `put` would change of `before`, as it was. */
const fields = (before: Place, put: object) =>
  Object.fromEntries(
    (["name", "text", "color"] as const).flatMap((key) =>
      key in put ? [[key, before[key] ?? ""]] : [],
    ),
  );

/** The file's text: a place a line, so that two changes of two places are changes of two lines. */
export function written({ json }: MapFile): string {
  const { places, ...rest } = json;
  const head = Object.entries({ map: 1, ...rest }).map(
    ([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  const list = (places as unknown[] | undefined) ?? [];
  const body = list.length
    ? `[\n${list.map((place) => `    ${JSON.stringify(place)}`).join(",\n")}\n  ]`
    : "[]";
  return `{\n${[...head, `  "places": ${body}`].join(",\n")}\n}\n`;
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
