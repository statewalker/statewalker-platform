// The contract of the maps: what a `.map.json` file holds, and the commands that make, read and change
// one. What they are drawn on are the base maps of org.statewalker.map-archives, and their layers are
// those of org.statewalker.geo-layers.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.maps";
const { command, key } = declare(ID);

/** What the names of its files end with. */
export const EXTENSION = ".map.json";
/** The components of its client half. */
export const MAP_EDITOR = "MapEditor";
export const MAP_NOTE = "MapNote";

/** How a map looks; `auto`: light or dark, as the page. */
export const LOOKS = ["auto", "light", "dark", "white", "grayscale", "black"] as const;
export type MapLook = (typeof LOOKS)[number];
/** How a map shows the heights of the ground. */
export const RELIEFS = ["off", "shaded", "ground"] as const;
export type Relief = (typeof RELIEFS)[number];
/** How far a map in 3D is tilted when nothing is said: from above its hills are not seen. */
export const TILT = 55;
export const MAX_TILT = 70;
/** The most places of a map: more of them are a layer's. */
export const MAX_PLACES = 2_000;
export const MAX_LAYERS = 30;
export const MAX_ZOOM = 20;

export const At = s.array(s.number(), {
  minItems: 2,
  maxItems: 2,
  description: "Longitude and latitude in degrees, in this order: [2.3522, 48.8566] is Paris",
});
export const Place = s.object({
  id: s.string({ maxLength: 100 }),
  at: At,
  name: s.optional(s.string({ maxLength: 500 })),
  text: s.optional(s.string({ maxLength: 20_000, description: "More about it, as plain text" })),
  color: s.optional(s.string({ maxLength: 50, description: 'As CSS writes it: "#d4543b"' })),
});
export type Place = Infer<typeof Place> & { at: [number, number] };

const Color = s.string({ maxLength: 50, description: 'As CSS writes it: "#2f6fd0"' });
const LayerFile = s.string({
  maxLength: 2000,
  description:
    "A GeoJSON file (.geojson), a data file with columns of longitude and latitude (.csv, .xlsx, .parquet, .jsonl), or a .sql file whose answer has them: its path from the map's folder, or as resource://<project>/<path>",
});
const Params = s.describe(
  s.record(s.union([s.string(), s.number(), s.boolean()])),
  'Values for the names that the query of a .sql file leaves open, { "kind": "cafe" } for: where kind = $kind. All of them: one that is not named is null',
);
const By = s.string({
  maxLength: 200,
  description: "A property of its shapes: each value, or each fifth of numbers, has a color",
});
const Opacity = s.number({ minimum: 0, maximum: 1 });
export const Layer = s.object({
  id: s.string({ maxLength: 100 }),
  file: LayerFile,
  name: s.optional(s.string({ maxLength: 200 })),
  color: s.optional(Color),
  by: s.optional(By),
  opacity: s.optional(Opacity),
  hidden: s.optional(s.boolean()),
  params: s.optional(Params),
});
export type Layer = Infer<typeof Layer>;

const Look = s.enum(LOOKS, {
  description: "How it looks; auto: light or dark, as the page that shows it",
});
const Zoom = s.number({
  minimum: 0,
  maximum: MAX_ZOOM,
  description: "0 the world, 5 a country, 10 a city, 15 a street",
});
const Relief = s.enum(RELIEFS, {
  description:
    "How it shows the heights of the ground, where base maps have them: shaded, light and shadow on the hills; ground, a map in 3D, which can be tilted and turned",
});
const Pitch = s.number({
  minimum: 0,
  maximum: MAX_TILT,
  description: `Of a map in 3D: how far it is tilted, in degrees; 0 from above, ${TILT} when absent`,
});
const Bearing = s.number({
  minimum: -360,
  maximum: 360,
  description: "Of a map in 3D: what is ahead, in degrees from north; 90 east",
});
export const MapContent = s.object({
  title: s.optional(s.string()),
  center: At,
  zoom: Zoom,
  look: Look,
  relief: Relief,
  pitch: s.optional(Pitch),
  bearing: s.optional(Bearing),
  places: s.array(Place),
  layers: s.array(Layer, { description: "From the lowest to the one above all" }),
});
export type MapContent = Omit<Infer<typeof MapContent>, "center" | "places"> & {
  center: [number, number];
  places: Place[];
};

const File = s.string({
  maxLength: 2000,
  description: `The map, as resource://<project>/<path>${EXTENSION}`,
});
const Title = s.string({ maxLength: 500, description: "What it is called" });
/** A place put on the map; one of an `id` that is there is changed, and keeps what is not named. */
const Put = s.strict({
  id: s.optional(
    s.string({
      maxLength: 100,
      description: "One that is there is changed; a new one when absent",
    }),
  ),
  at: s.optional(At),
  name: s.optional(s.string({ maxLength: 500 })),
  text: s.optional(s.string({ maxLength: 20_000, description: "More about it, as plain text" })),
  color: s.optional(s.string({ maxLength: 50, description: 'As CSS writes it: "#d4543b"' })),
});
export type Put = Infer<typeof Put>;
const Puts = s.array(Put, {
  maxItems: MAX_PLACES,
  description: "Places to put on it, or to change: a new one needs `at`",
});

/** A layer put on the map; one of an `id` that is there is changed, and keeps what is not named. */
const PutLayer = s.strict({
  id: s.optional(
    s.string({
      maxLength: 100,
      description: "One that is there is changed; a new one when absent",
    }),
  ),
  file: s.optional(LayerFile),
  name: s.optional(s.string({ maxLength: 200 })),
  color: s.optional(Color),
  by: s.optional(By),
  opacity: s.optional(Opacity),
  hidden: s.optional(s.boolean()),
  params: s.optional(Params),
  index: s.optional(
    s.integer({ minimum: 0, description: "Where it is among the layers: 0 is the lowest" }),
  ),
});
export type PutLayer = Infer<typeof PutLayer>;
const Layers = s.array(PutLayer, {
  maxItems: MAX_LAYERS,
  description: "Files to draw on it, or layers to change: a new one needs `file`",
});

const named = (description: string) => s.object({ file: s.string() }, { description });
const errors = {
  "not-a-map": named(`"{file}" is no map: its name has to end with ${EXTENSION}`),
  "no-area": s.object(
    { area: s.string() },
    { description: 'No place "{area}" is known here: give its center and zoom' },
  ),
  "no-at": named("A new place needs `at`, its longitude and latitude"),
  "too-many": s.object(
    { max: s.number() },
    { description: "A map has at most {max} places of its own" },
  ),
  "no-file": named("A new layer needs `file`, a GeoJSON file"),
  "bad-layer": s.object(
    { file: s.string(), reason: s.string() },
    { description: 'No layer can be made of "{file}": {reason}' },
  ),
  "too-many-layers": s.object(
    { max: s.number() },
    { description: "A map has at most {max} layers" },
  ),
} as const;
const reading = {
  "not-found": named('No map "{file}"'),
  "not-a-map": errors["not-a-map"],
  unreadable: s.object(
    { file: s.string(), reason: s.string() },
    { description: '"{file}" can\'t be read as a map: {reason}' },
  ),
} as const;

const Area = s.string({
  maxLength: 200,
  description:
    "A country, a region or a town that it shows: in place of its center and zoom. Addresses are not known",
});

export const NewMap = command("new", {
  title: "New Map…",
  description:
    "Makes a map: a file that shows an area with places on it, drawn on the base maps of this server. The name is asked for when no file is given.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["map", "places", "geography", "create", "pins"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    title: s.optional(Title),
    area: s.optional(Area),
    center: s.optional(At),
    zoom: s.optional(Zoom),
    look: s.optional(Look),
    relief: s.optional(Relief),
    pitch: s.optional(Pitch),
    bearing: s.optional(Bearing),
    places: s.optional(Puts),
    layers: s.optional(Layers),
  }),
  output: s.union([
    s.object({ file: s.string(), ids: s.array(s.string()), layers: s.array(s.string()) }),
    s.object({ cancelled: s.boolean() }),
  ]),
  errors: {
    ...errors,
    exists: named('"{file}" is there already'),
    "no-name": s.object({}, { description: "No page can ask for its name: give the file" }),
  },
});

export const ReadMap = command("read", {
  title: "Read a Map",
  description:
    "Says what a map shows: its center, its zoom, its look, how it shows the heights of the ground, its places and its layers.",
  categories: ["Files"],
  tags: ["maps.read"],
  keywords: ["map", "places", "pins", "coordinates"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ file: File }),
  output: s.object({ file: s.string(), map: MapContent }),
  errors: reading,
});

const change = {
  title: s.optional(Title),
  area: s.optional(Area),
  center: s.optional(At),
  zoom: s.optional(Zoom),
  look: s.optional(Look),
  relief: s.optional(Relief),
  pitch: s.optional(Pitch),
  bearing: s.optional(Bearing),
  put: s.optional(Puts),
  remove: s.optional(
    s.array(s.string(), { maxItems: MAX_PLACES, description: "The ids of places to take away" }),
  ),
  layers: s.optional(Layers),
  removeLayers: s.optional(
    s.array(s.string(), {
      maxItems: MAX_LAYERS,
      description: "The ids of layers to take away: their files stay",
    }),
  ),
};
const Change = s.strict(change, {
  description: "An empty title, name, text, color or property takes it away",
});
export type Change = Infer<typeof Change>;

export const ChangeMap = command("change", {
  title: "Change a Map",
  description:
    "Changes what a map shows: where it looks at first, its look, its title, its places and its layers of GeoJSON files, which are put, changed and taken away by their ids. All that is not named stays. `undo` of the answer takes it back: give it as the next change.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["map", "places", "pins", "layers", "geojson", "add", "move", "edit"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File, ...change }),
  output: s.object({
    file: s.string(),
    ids: s.array(s.string(), { description: "The places that were put, in their order" }),
    layers: s.array(s.string(), { description: "And the layers that were put" }),
    undo: Change,
  }),
  errors: { ...reading, ...errors },
});

export type NotRead =
  | Failed<"not-found", { file: string }>
  | Failed<"not-a-map", { file: string }>
  | Failed<"unreadable", { file: string; reason: string }>;
export type NotChanged =
  | NotRead
  | Failed<"no-area", { area: string }>
  | Failed<"no-at", { file: string }>
  | Failed<"too-many", { max: number }>
  | Failed<"no-file", { file: string }>
  | Failed<"bad-layer", { file: string; reason: string }>
  | Failed<"too-many-layers", { max: number }>;

/** The editor of a map's file, and a map in a note. */
export const EDITOR = key("editor");
export const NOTE = key("note");
