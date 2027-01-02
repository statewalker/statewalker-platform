// The contract of the layers of maps: GeoJSON files of shapes, the commands that find and change what
// they hold, and the adapter that maps draw them with.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.geo-layers";
const { adapter, change, command } = declare(ID);

/** What the names of its files end with. */
export const SHAPES = ".geojson";
export const isLayer = (file: string) => file.toLowerCase().endsWith(SHAPES);
/** The longest file that is taken, in bytes. */
export const MAX_FILE = 500_000_000;
/** The most shapes that one change is about, and the most of an area that are looked through. */
export const MAX_CHANGED = 1000;
export const MAX_LOOKED = 50_000;
/** The last zoom that has tiles of its own, 15 cm apart: closer, these are drawn larger. */
export const DEEPEST = 16;
/** Where a layer's tiles are, among the fragment's routes: `tiles/<key>/<z>/<x>/<y>`, and after that
 * the property that each shape is to tell the value of, encoded as in an address. */
export const TILES = "tiles";

/** West, south, east, north. */
export type GeoBox = [west: number, south: number, east: number, north: number];

const File = s.string({
  maxLength: 2000,
  description: `The layer's file, as resource://<project>/<path>${SHAPES}`,
});
const At = s.array(s.number(), {
  minItems: 2,
  maxItems: 2,
  description: "Longitude and latitude in degrees, in this order: [2.3522, 48.8566] is Paris",
});
const Box = s.array(s.number(), {
  minItems: 4,
  maxItems: 4,
  description: "West, south, east and north in degrees: [2.25, 48.81, 2.42, 48.91] is Paris",
});
const Value = s.union([s.string(), s.number(), s.boolean()]);

const named = (description: string) => s.object({ file: s.string() }, { description });
const opening = {
  "not-found": named('No file "{file}"'),
  "not-a-layer": named(`"{file}" is no layer: its name has to end with ${SHAPES}`),
  unreadable: s.object(
    { file: s.string(), line: s.integer(), reason: s.string() },
    { description: '"{file}" can\'t be read, line {line}: {reason}' },
  ),
  "too-large": s.object(
    { file: s.string(), size: s.integer(), max: s.integer() },
    { description: '"{file}" has {size} MB, and a layer {max} MB at most' },
  ),
  reading: s.object(
    { file: s.string(), done: s.integer() },
    { description: '"{file}" is being read, {done}% so far: ask again in some seconds' },
  ),
} as const;
export type NotOpened =
  | Failed<"not-found", { file: string }>
  | Failed<"not-a-layer", { file: string }>
  | Failed<"unreadable", { file: string; line: number; reason: string }>
  | Failed<"too-large", { file: string; size: number; max: number }>
  | Failed<"reading", { file: string; done: number }>;

// ---- what it holds ------------------------------------------------------------------------------

const Field = s.object({
  name: s.string(),
  type: s.enum(["number", "text", "yes/no", "other", "mixed"]),
  count: s.integer({ description: "How many shapes have it" }),
  min: s.optional(s.number()),
  max: s.optional(s.number()),
});
const Values = s.object({
  property: s.string(),
  different: s.integer({ description: "How many different values there are" }),
  most: s.array(s.object({ value: Value, count: s.integer() }), {
    description: "The most frequent values",
  }),
  steps: s.array(s.number(), {
    description: "Of numbers: where each fifth of the shapes begins, from the smallest on",
  }),
});
export type Field = Infer<typeof Field>;
export type Values = Infer<typeof Values>;
const Description = s.object({
  file: s.string(),
  count: s.integer(),
  points: s.integer(),
  lines: s.integer(),
  areas: s.integer(),
  box: s.optional(Box),
  fields: s.array(Field, { description: "The properties that its shapes have" }),
  part: s.optional(
    s.integer({ description: "The properties were looked up in one shape of so many" }),
  ),
  values: s.optional(Values),
});
export type Description = Omit<Infer<typeof Description>, "box"> & { box?: GeoBox };

export const DescribeLayer = command("describe", {
  title: "Describe a Map Layer",
  description:
    "Says what a GeoJSON file holds: how many points, lines and areas, where they lie, and which properties they have. With `property` also the values of that one.",
  categories: ["Files"],
  tags: ["maps.read"],
  keywords: ["geojson", "map", "fields", "attributes", "statistics"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    file: File,
    property: s.optional(
      s.string({ maxLength: 200, description: "The property whose values are told" }),
    ),
  }),
  output: Description,
  errors: opening,
});

const Found = s.object({
  id: s.string(),
  kind: s.enum(["point", "line", "area"]),
  name: s.optional(s.string()),
  at: At,
  box: s.optional(Box),
  distance: s.optional(s.number({ description: "In meters, from `near`" })),
  properties: s.optional(s.record(s.json({}))),
  geometry: s.optional(s.json({ description: "As GeoJSON" })),
  cut: s.optional(s.boolean({ description: "It is too long to be told whole" })),
});
export type Found = Omit<Infer<typeof Found>, "at" | "box"> & {
  at: [number, number];
  box?: GeoBox;
};
const query = {
  ids: s.optional(s.array(s.string(), { maxItems: MAX_CHANGED, description: "Only these" })),
  box: s.optional(Box),
  near: s.optional(
    s.object(
      { at: At, meters: s.number({ minimum: 0, maximum: 1_000_000 }) },
      { description: "What is no farther from a place; the nearest come first" },
    ),
  ),
  where: s.optional(
    s.array(
      s.object({
        property: s.string({ maxLength: 200 }),
        is: s.optional(Value),
        min: s.optional(s.number()),
        max: s.optional(s.number()),
      }),
      { maxItems: 20, description: "What their properties are; all of it is so" },
    ),
  ),
  text: s.optional(s.string({ maxLength: 500, description: "In any of the properties" })),
  geometry: s.optional(s.boolean({ description: "Say their geometry too" })),
  from: s.optional(s.integer({ minimum: 0, description: "Skip so many" })),
  rows: s.optional(s.integer({ minimum: 1, maximum: 200, description: "20 when absent" })),
};
const Query = s.strict(query);
export type Query = Infer<typeof Query>;

const tooMany = s.object(
  { max: s.integer() },
  { description: "More than {max} shapes lie there: take a smaller area" },
);
export const FindShapes = command("find", {
  title: "Find Shapes of a Map Layer",
  description:
    "Finds points, lines and areas of a GeoJSON file: those that touch a box, lie near a place, have some properties, or a text in them. Without any of these it lists all.",
  categories: ["Files"],
  tags: ["maps.read"],
  keywords: ["geojson", "near", "within", "search", "map", "query"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({ file: File, ...query }),
  output: s.object({
    file: s.string(),
    total: s.integer(),
    shapes: s.array(Found),
  }),
  errors: { ...opening, "too-many": tooMany },
});
export type Listed = { file: string; total: number; shapes: Found[] };

// ---- changes ------------------------------------------------------------------------------------

const Put = s.strict({
  id: s.optional(s.string({ description: "The shape that is changed; a new one when absent" })),
  geometry: s.optional(
    s.json({
      description:
        'As GeoJSON, in degrees: {"type":"Point","coordinates":[2.35,48.85]}. A new shape needs it',
    }),
  ),
  properties: s.optional(
    s.record(s.json({}), {
      description: "Those named are set, null takes one away, and the others stay",
    }),
  ),
});
export type Put = Infer<typeof Put>;
const changes = {
  put: s.optional(
    s.array(Put, { maxItems: MAX_CHANGED, description: "Shapes to add or to change" }),
  ),
  remove: s.optional(
    s.array(s.string(), { maxItems: MAX_CHANGED, description: "The ids of shapes to take away" }),
  ),
};
const Changes = s.strict(changes);
export type Changes = Infer<typeof Changes>;

const Edited = s.object({
  file: s.string(),
  changed: s.integer(),
  ids: s.array(s.string(), { description: "The shapes that were put, in their order" }),
});
export type Edited = Infer<typeof Edited>;

export const ChangeShapes = command("change", {
  title: "Change Shapes of a Map Layer",
  description:
    "Adds, changes and removes points, lines and areas of a GeoJSON file, all of it or none. An id holds until somebody else writes the file: find it first. The undo command takes the change back.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["geojson", "add", "edit", "properties", "map"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File, ...changes }),
  output: Edited,
  errors: {
    ...opening,
    "no-shape": s.object({ id: s.string() }, { description: 'No shape "{id}" is in this file' }),
    "bad-shape": s.object(
      { number: s.integer(), reason: s.string() },
      { description: "Shape {number} can't be put: {reason}" },
    ),
  },
});
export type NotEdited =
  | NotOpened
  | Failed<"no-shape", { id: string }>
  | Failed<"bad-shape", { number: number; reason: string }>;

export const UndoShapes = command("undo", {
  title: "Undo in a Map Layer",
  description:
    "Takes back the caller's own last change of a GeoJSON file's shapes. What others changed since stays.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["revert", "back", "geojson"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File }),
  output: Edited,
  errors: opening,
});
export const RedoShapes = command("redo", {
  title: "Redo in a Map Layer",
  description: "Makes the change again that the caller took back last.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["again", "geojson"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File }),
  output: Edited,
  errors: opening,
});

// ---- for the maps of other fragments ------------------------------------------------------------

/** A layer as a map draws it. */
export interface Opened {
  /** Where its tiles are: `<tiles>/{z}/{x}/{y}` among this fragment's routes. */
  tiles: string;
  deepest: number;
  box?: GeoBox;
  points: number;
  lines: number;
  areas: number;
  rev: number;
  /** The last changes, by the tiles they made wrong: a page that has seen the one before the first of
   * them asks only for these anew. */
  recent: { rev: number; tiles: string[] }[];
}

export interface GeoLayersApi {
  open(file: string): Promise<Opened | NotOpened>;
  describe(file: string, property?: string): Promise<Description | NotOpened>;
  find(
    file: string,
    query: Query,
  ): Promise<Listed | NotOpened | Failed<"too-many", { max: number }>>;
  change(file: string, changes: Changes): Promise<Edited | NotEdited>;
  undo(file: string): Promise<Edited | NotOpened>;
  redo(file: string): Promise<Edited | NotOpened>;
  /** Files were moved by this runtime: what is known of them goes with them. */
  moved(moves: readonly { from: string; to: string }[]): Promise<void>;
}
/** The layers, for whoever calls. */
export const GeoLayers = adapter<GeoLayersApi>("layers");

const ChangedSchema = s.object({
  file: s.string(),
  rev: s.integer(),
  /** Those that are to be asked for anew. */
  tiles: s.array(s.string()),
});
/** A layer changed, by whomever. */
export const LayerChanged = change<Infer<typeof ChangedSchema>>("changed");
