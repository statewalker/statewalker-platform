// The public contract of the base maps: regions of a map of the world (streets, places, water, land),
// copied once to this application's server, and given to pages from there: as vector tiles, with the
// fonts, the icons and the styles that they are drawn with. Every user of the server shares them.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.map-archives";
const { command, adapter, change, viewObject, key } = declare(ID);

/** How near a map can be looked at: the zoom of its last tiles. 15 has each building's own outline. */
export const DEEPEST = 15;
/** When nothing is said: streets with their names, and houses. */
export const DETAIL = 14;
/** Of the whole world: countries and large cities. */
export const WORLD_DETAIL = 6;
export const WORLD = "world";
/** The same of the heights: a point each 20 m at the nearest, and of the whole world each 5 km. */
export const HEIGHTS_DETAIL = 12;
export const WORLD_HEIGHTS_DETAIL = 4;

/** The looks a map has. */
export const FLAVORS = ["light", "dark", "white", "grayscale", "black"] as const;
export type Flavor = (typeof FLAVORS)[number];

/** The settings: another world file than the public ones, and another place of fonts and icons. */
export const SOURCE = "source";
export const ASSETS = "assets";
/** And another file of heights. */
export const HEIGHTS = "heights";
export const SETTINGS = key("base-maps");

/** The component that draws the view. */
export const BASE_MAPS = "BaseMaps";

/** West, south, east, north, in degrees. */
export type Box = [number, number, number, number];
const Box = s.json<Box>({
  type: "array",
  items: { type: "number" },
  minItems: 4,
  maxItems: 4,
  description: "West, south, east, north, in degrees: [2.2, 48.8, 2.5, 48.9]",
});

const Region = s.object({
  id: s.string(),
  name: s.string(),
  box: Box,
  detail: s.integer({ description: "The zoom of its last tiles" }),
  tiles: s.integer(),
  bytes: s.integer(),
  heights: s.optional(s.boolean({ description: "It is the heights of the ground there" })),
  made: s.string({ description: "Of which day its data is, as 2026-12-30" }),
  state: s.enum(["ready", "loading"]),
  job: s.optional(s.string({ description: "The job that downloads it, when it is yours" })),
  done: s.optional(s.number({ description: "How much of it is here, from 0 to 1" })),
});
export type Region = Infer<typeof Region>;

const Area = s.object({
  name: s.string(),
  in: s.optional(s.string({ description: "The country that it is in" })),
  kind: s.enum(["world", "country", "region", "town"]),
  box: Box,
});
export type Area = Infer<typeof Area>;

const AreaName = s.optional(
  s.string({
    maxLength: 200,
    description:
      'A country, a region or a town, in English, German, French, Russian or its own language ("world": all of it)',
  }),
);
const Detail = s.optional(
  s.integer({
    minimum: 0,
    maximum: DEEPEST,
    description: `How near one can look: 6 countries, 10 towns, 13 streets, 14 streets with all names, 15 each building. ${DETAIL} when absent, ${WORLD_DETAIL} for the world`,
  }),
);

const Heights = s.optional(
  s.boolean({
    description: `true: the heights of the ground instead of the streets, for shading and for a map in 3D. Their detail is 4 for mountain ranges, 8 large valleys, 10 hills and valleys, 12 each slope: ${HEIGHTS_DETAIL} when absent and at the most, ${WORLD_HEIGHTS_DETAIL} for the world`,
  }),
);

const none = (description: string) => s.object({}, { description });
const errors = {
  "no-area": s.object({ area: s.string() }, { description: 'No place "{area}" is known here' }),
  "no-box": none("Name an area, or give its box: west, south, east, north, in degrees"),
  "too-large": s.object(
    { tiles: s.number(), max: s.number() },
    {
      description:
        "This would be {tiles} million tiles, and at most {max} go at once: choose a smaller area, or less detail",
    },
  ),
  empty: none("The map of the world has nothing there"),
  "no-source": s.object(
    { host: s.string(), reason: s.string() },
    { description: "The map of the world at {host} can't be read: {reason}" },
  ),
  "no-store": none("This server has no store for big files, which base maps are kept in"),
  "not-allowed": none(
    "Only people whom a keeper of this server trusts add base maps to it. Ask one to trust you, in Settings > People",
  ),
  "keepers-source": none(
    "Only a keeper of this server takes base maps, fonts and icons from addresses of their own. Empty the settings to take them from the public ones",
  ),
} as const;

const Planned = s.object({
  name: s.string(),
  box: Box,
  detail: s.integer(),
  tiles: s.integer({ description: "How many tiles it has" }),
  bytes: s.integer({ description: "How large it is" }),
  made: s.string({ description: "Of which day its data is, as 2026-12-30" }),
  from: s.string({ description: "The server that it comes from" }),
  heights: s.optional(s.boolean()),
  here: s.optional(s.string({ description: "A base map that has all of it already" })),
});
export type Planned = Infer<typeof Planned>;

export const ListRegions = command("list", {
  title: "List Base Maps",
  description:
    "Lists the base maps on this server: regions of the map of the world, with their streets, places, water and land, or the heights of the ground there, that maps are drawn on without any other server.",
  categories: ["Files"],
  tags: ["maps.read"],
  keywords: ["map", "region", "area", "streets", "offline", "openstreetmap"],
  access: "read",
  expose: ["agent", "mcp"],
  output: s.object({
    regions: s.array(Region),
    add: s.boolean({ description: "Whether you may add one" }),
    remove: s.boolean({ description: "Whether you may delete one" }),
  }),
});

export const FindArea = command("find-area", {
  title: "Find an Area",
  description:
    "Finds countries, regions and towns by their name, each with the box around it. It asks no other server, and knows no streets.",
  categories: ["Files"],
  tags: ["maps.read"],
  keywords: ["map", "place", "city", "country", "coordinates", "box"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    text: s.string({ maxLength: 200, description: "Its name, or how it begins" }),
    rows: s.optional(s.integer({ minimum: 1, maximum: 50, description: "The most answers; 10" })),
  }),
  output: s.object({ areas: s.array(Area) }),
});

export const PlanRegion = command("plan", {
  title: "Plan a Base Map",
  description:
    "Says how large the base map of an area would be, without downloading it: its tiles and its bytes.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["map", "size", "region", "download"],
  access: "write",
  expose: ["agent", "mcp"],
  input: s.strict({ area: AreaName, box: s.optional(Box), detail: Detail, heights: Heights }),
  output: Planned,
  errors,
});

export const DownloadRegion = command("download", {
  title: "Download a Base Map",
  description:
    "Copies an area of the map of the world (OpenStreetMap, as Protomaps publishes it) to this server, with the fonts and icons that it needs: maps of that area are then drawn without any other server. With `heights` it copies how high the ground is there (Mapterhorn, from open data of many countries). Plan it first and tell the person its size. It is a job: it answers at once.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["map", "region", "offline", "openstreetmap", "protomaps", "add"],
  expose: ["agent", "mcp"],
  input: s.strict({
    area: AreaName,
    box: s.optional(Box),
    detail: Detail,
    heights: Heights,
    name: s.optional(
      s.string({ maxLength: 200, description: "What it is called; the area's name when absent" }),
    ),
  }),
  output: s.object({
    job: s.string({ description: "The job that downloads it" }),
    region: Region,
  }),
  errors: {
    ...errors,
    exists: s.object(
      { name: s.string() },
      { description: '"{name}" is here already, or on its way' },
    ),
  },
});

export const RemoveRegion = command("remove", {
  title: "Delete a Base Map",
  description:
    "Deletes a base map for every user of this server. Only a keeper of the server may. It can be downloaded again.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["map", "region", "free", "space"],
  expose: ["agent", "mcp"],
  input: s.strict({
    id: s.string({ description: "Its id, as the list says it" }),
    confirm: s.optional(
      s.boolean({ description: "false: without asking the person, who said yes already" }),
    ),
  }),
  output: s.object({ removed: s.boolean({ description: "false: the person said no" }) }),
  errors: {
    "not-found": s.object({ id: s.string() }, { description: 'No base map "{id}"' }),
    "not-a-keeper": none(
      "Only a keeper of this server deletes its base maps, as all its users share them",
    ),
    "nobody-to-ask": none("No page can ask the person: pass confirm: false once they said yes"),
  },
});

export const ShowBaseMaps = command("show", {
  title: "Base Maps",
  description: "Shows the base maps on this server, and adds one.",
  categories: ["Files"],
  tags: ["files", "maps"],
  keywords: ["map", "region", "offline", "download"],
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

export const BaseMapsView = viewObject("base-maps");

/** What a page draws the base map with. */
export interface Drawn {
  /** Changes with the base maps that are here: part of each address, so that a page may keep what
   * it was given. */
  rev: string;
  /** The base maps here; none: there is nothing to draw on. */
  regions: number;
  /** All of them lie in it. */
  box?: Box;
  /** The zoom of the last tiles. */
  deepest: number;
  /** Who made the data: always shown with the map. */
  credits: string;
  /** The heights that are here. */
  relief?: Relief;
}
export interface Relief {
  /** As `rev` above. The address of a tile, a picture 512 pixels wide, is `heightsOf(rev)`. */
  rev: string;
  box: Box;
  deepest: number;
  /** Who measured them: always shown with them, as a link where there is one. */
  credits: string;
  link?: string;
}

/** The base maps, as their caller may use them. */
export interface BaseMapsApi {
  /** What there is to draw on, for a page: a style's address is `styleOf(rev, …)`. */
  drawn(): Promise<Drawn>;
  list(): Promise<Region[]>;
  areas(text: string, rows?: number): Promise<Area[]>;
  plan(wanted: Wanted): Promise<Planned | NotPlanned>;
  download(
    wanted: Wanted & { name?: string },
  ): Promise<{ job: string; region: Region } | NotPlanned | Failed<"exists", { name: string }>>;
  remove(id: string): Promise<true | Failed<"not-found", { id: string }> | Failed<"not-a-keeper">>;
  /** Whether the caller may add one, and delete one. */
  may(): Promise<{ add: boolean; remove: boolean }>;
}
export interface Wanted {
  area?: string;
  box?: Box;
  detail?: number;
  heights?: boolean;
}
export type NotPlanned =
  | Failed<"no-area", { area: string }>
  | Failed<"no-box">
  | Failed<"too-large", { tiles: number; max: number }>
  | Failed<"empty">
  | Failed<"no-source", { host: string; reason: string }>
  | Failed<"no-store">
  | Failed<"not-allowed">
  | Failed<"keepers-source">;
export const BaseMaps = adapter<BaseMapsApi>("base-maps");

/** The style of the map, among the fragment's routes: its tiles, fonts and icons are addresses
 * `fragment://<fragment>/<path>`, which a page asks through its connection. `language`: of the names
 * on it, such as `fr`. */
export const styleOf = (rev: string, flavor: Flavor, language: string) =>
  `styles/${rev}/${flavor}/${language}.json`;

/** The tiles of heights, among the routes: red, green and blue say them in meters, as
 * `red * 256 + green + blue / 256 - 32768`. Where nothing was measured, as at sea, there is none. */
export const heightsOf = (rev: string) => `heights/${rev}/{z}/{x}/{y}`;
/** Who measured them, in which country, and the license of each: a list as JSON. */
export const HEIGHTS_SOURCES = "licenses/heights.json";

/** The base maps of this server are others now. */
export const BaseMapsChanged = change<Record<string, never>>("changed");
