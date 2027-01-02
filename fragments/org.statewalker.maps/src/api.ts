// The contract of the maps: what a `.map.json` file holds, and the commands that make, read and change
// one. What they are drawn on are the base maps of org.statewalker.map-archives.

import type { Failed, View } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { ViewRef } from "@statewalker/core.sdk/views";

export const ID = "org.statewalker.maps";
const { command, adapter, key } = declare(ID);

/** What the names of its files end with. */
export const EXTENSION = ".map.json";
/** The components of its client half. */
export const MAP_EDITOR = "MapEditor";
export const MAP_NOTE = "MapNote";

/** How a map looks; `auto`: light or dark, as the page. */
export const LOOKS = ["auto", "light", "dark", "white", "grayscale", "black"] as const;
export type MapLook = (typeof LOOKS)[number];
/** The most places of a map: more of them are a layer's. */
export const MAX_PLACES = 2_000;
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

const Look = s.enum(LOOKS, {
  description: "How it looks; auto: light or dark, as the page that shows it",
});
const Zoom = s.number({
  minimum: 0,
  maximum: MAX_ZOOM,
  description: "0 the world, 5 a country, 10 a city, 15 a street",
});
export const MapContent = s.object({
  title: s.optional(s.string()),
  center: At,
  zoom: Zoom,
  look: Look,
  places: s.array(Place),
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
    places: s.optional(Puts),
  }),
  output: s.union([
    s.object({ file: s.string(), ids: s.array(s.string()) }),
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
  description: "Says what a map shows: its center, its zoom, its look and its places.",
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
  put: s.optional(Puts),
  remove: s.optional(
    s.array(s.string(), { maxItems: MAX_PLACES, description: "The ids of places to take away" }),
  ),
};
const Change = s.strict(change, {
  description: "An empty title, name, text or color takes it away",
});
export type Change = Infer<typeof Change>;

export const ChangeMap = command("change", {
  title: "Change a Map",
  description:
    "Changes what a map shows: where it looks at first, its look, its title, and its places, which are put, changed and taken away by their ids. All that is not named stays. `undo` of the answer takes it back: give it as the next change.",
  categories: ["Files"],
  tags: ["maps.write"],
  keywords: ["map", "places", "pins", "add", "move", "edit"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File, ...change }),
  output: s.object({
    file: s.string(),
    ids: s.array(s.string(), { description: "The places that were put, in their order" }),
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
  | Failed<"too-many", { max: number }>;

/** What opens a map's file, and what shows one in a note. */
export const Editing = adapter<View<ViewRef>>("editor");
export const InNote = adapter<View<ViewRef>>("note");
export const EDITOR = key("editor");
export const NOTE = key("note");
