// The drawings' public contract: a `.drawing` file is a drawing, one object a line, each a JSON
// object of its own. A call changes it in steps, all of them or none, and each person takes back
// their own. What is drawn comes as vector tiles from the fragment's routes.

import type { Failed } from "@statewalker/core.sdk";
import { declare, type Infer, type Schema, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.drawing";
const { command, adapter, change } = declare(ID);

/** What the name of a drawing's file ends with. */
export const EXTENSION = ".drawing";
/** A file of very many shapes, as maps are made of: it opens in the same editor. */
export const SHAPES = ".geojson";
export const hasShapes = (file: string) => file.toLowerCase().endsWith(SHAPES);
/** The largest file, in bytes. */
export const MAX_FILE = 30_000_000;
/** And of a GeoJSON file. */
export const MAX_SHAPES = 500_000_000;
/** The longest object, as JSON, in characters. */
export const MAX_OBJECT = 1_000_000;
/** The most steps of one call, and of one person that can be taken back. */
export const MAX_STEPS = 1000;
export const MAX_UNDO = 200;
/** The most objects of one answer, and how many when nothing is said. */
export const MAX_ROWS = 1000;
export const ROWS = 200;
/** What a drawing's tiles are asked under: `tiles/<key>/<z>/<x>/<y>`. */
export const TILES = "tiles";
/** And the whole drawing as an SVG picture: `pictures/<key>`. */
export const PICTURES = "pictures";
/** The component that draws them. */
export const VECTOR_MAP = "VectorMap";
/** The one that shows a drawing in a note: its picture, and the drawing itself once it is clicked. */
export const VECTOR_NOTE = "VectorNote";

// ---- what an object is -----------------------------------------------------------------------

const Size = (description: string) => s.number({ minimum: 0, description });
const Pair = (description: string) =>
  s.array(s.number(), { minItems: 2, maxItems: 2, description });

export const RectangleProps = s.strict({
  w: Size("Its width"),
  h: Size("Its height"),
  r: s.optional(Size("How round its corners are: a radius")),
});
export const EllipseProps = s.strict({ w: Size("Its width"), h: Size("Its height") });
export const PathProps = s.strict({
  pieces: s.array(
    s.strict({
      closed: s.optional(s.boolean()),
      points: s.array(
        s.strict({
          x: s.number(),
          y: s.number(),
          in: s.optional(Pair("The handle of the curve that comes here, from the point")),
          out: s.optional(Pair("The handle of the curve that goes on from here, from the point")),
        }),
        { minItems: 1 },
      ),
    }),
    { minItems: 1, description: "Each a line through points, straight where no handles are" },
  ),
});
export const TextProps = s.strict({
  text: s.string({ maxLength: 100_000 }),
  w: s.optional(
    Size("How wide its column is: longer lines are broken. Absent: as wide as its longest line"),
  ),
  size: s.optional(s.number({ minimum: 1, maximum: 10_000, description: "Of its letters; 16" })),
  weight: s.optional(s.integer({ description: "400, or 600 for bold" })),
  align: s.optional(s.enum(["left", "center", "right"])),
  lead: s.optional(
    s.number({ minimum: 0.5, maximum: 5, description: "From line to line, in sizes; 1.3" }),
  ),
});
const End = s.strict({
  node: s.optional(s.string({ description: "The id of the object that it follows" })),
  x: s.optional(s.number()),
  y: s.optional(s.number()),
});
export const ArrowProps = s.strict({
  from: End,
  to: End,
  bow: s.optional(s.number({ minimum: -2, maximum: 2, description: "How bent it is; 0.15" })),
});
export const InkProps = s.strict({
  size: s.number({ minimum: 0.01, maximum: 10_000, description: "How thick it is" }),
  points: s.string({
    pattern: /^[A-Za-z0-9+/]+$/,
    description:
      "The way of the pen: how far right and down each point is from the one before, the first from 0, in parts of a unit, packed as the numbers of a source map (base64 VLQ)",
  }),
  parts: s.optional(s.number({ minimum: 0.001, maximum: 1_000_000, description: "Of a unit; 10" })),
  force: s.optional(
    s.string({
      pattern: /^[A-Za-z0-9+/]*$/,
      description: "How hard the pen pressed at each point, 0 to 100, packed likewise",
    }),
  ),
  even: s.optional(s.boolean({ description: "As thick everywhere: a highlighter" })),
});
/** Of a group or a layer. */
export const HolderProps = s.object({});

const Six = s.json<readonly [number, number, number, number, number, number]>({
  type: "array",
  items: { type: "number" },
  minItems: 6,
  maxItems: 6,
  description:
    "Its place in what it is in, as in SVG's matrix(a b c d e f): move, size, turn, mirror, skew",
});
const Colour = (description: string) => s.string({ maxLength: 100, description });
export const StyleSchema = s.strict({
  fill: s.optional(Colour('The colour of its area, or of its letters: "#ff4f00", "none"')),
  stroke: s.optional(Colour('The colour of its line, "none" for none')),
  width: s.optional(s.number({ minimum: 0, maximum: 100_000, description: "Of its line" })),
  opacity: s.optional(s.number({ minimum: 0, maximum: 1 })),
  dash: s.optional(
    s.array(s.number({ minimum: 0 }), {
      maxItems: 20,
      description: "The line in dashes: how long one is, the gap, and so on; [] for none",
    }),
  ),
});
const Props = s.json<Record<string, unknown>>({
  type: "object",
  description: "What it holds of its own, by its kind",
});
const Name = s.string({ maxLength: 500 });

/** One thing of what an object of another fragment's kind looks like (`ObjectKinds`): an object of
 * ours, without a name or an order of its own. Of each object all areas are under all lines, and
 * those under all words. */
const PartSchema = s.strict({
  kind: s.enum(["rectangle", "ellipse", "path", "text"]),
  m: s.optional(Six),
  style: s.optional(StyleSchema),
  props: Props,
});
export type DrawnPart = Infer<typeof PartSchema>;

const ObjectSchema = s.object({
  id: s.string(),
  kind: s.string(),
  parent: s.nullable(s.string({ description: "The group or layer it is in" })),
  order: s.string({ description: "Its place among those beside it: a later text is above" }),
  m: Six,
  name: s.optional(s.string()),
  hidden: s.optional(s.boolean()),
  locked: s.optional(s.boolean()),
  style: s.optional(StyleSchema),
  props: Props,
  drawn: s.optional(
    s.array(PartSchema, {
      description: "What one of another fragment's kind looks like: that fragment works it out",
    }),
  ),
});
/** An object of a drawing, as its line in the file says it. */
export type DrawingObject = Infer<typeof ObjectSchema>;

const BoxSchema = s.object({ x: s.number(), y: s.number(), w: s.number(), h: s.number() });

// ---- the steps of a change ---------------------------------------------------------------------

const Ids = s.array(s.string(), { minItems: 1, description: "The objects, by their ids" });
const Id = s.string({ pattern: /^[\w-]{1,100}$/, description: "Its id; made when absent" });
const Parent = s.nullable(s.string(), {
  description: "The group or layer it goes into; null: the drawing itself",
});

const step = <const N extends string, P extends Record<string, Schema>>(name: N, more: P) =>
  s.strict({ do: s.literal(name), ...more });

/** What a change is made of. Each works on what those before it left. */
export const StepSchema = s.union([
  s.strict(
    {
      do: s.literal("create"),
      id: s.optional(Id),
      kind: s.string({
        description:
          "rectangle {w, h, r?}; ellipse {w, h}; text {text, w?, size?, weight?, align?, lead?}; path {pieces: [{points: [{x, y, in?, out?}], closed?}]}; arrow {from, to, bow?}, each end {node: <id of what it follows>} or {x, y}; ink {size, points, parts?, force?, even?}, what a pen wrote, in the color of its stroke; group {} and layer {}, which hold others; and the kinds that other fragments add, as their help says",
      }),
      x: s.optional(s.number({ description: "Where its own corner goes; y grows downwards" })),
      y: s.optional(s.number()),
      m: s.optional(Six),
      parent: s.optional(Parent),
      name: s.optional(Name),
      style: s.optional(StyleSchema),
      props: s.optional(Props),
    },
    { description: "Makes an object, above all others in its parent" },
  ),
  step("remove", { ids: Ids }),
  s.strict(
    {
      do: s.literal("transform"),
      ids: Ids,
      move: s.optional(Pair("Right and down, in units")),
      turn: s.optional(s.number({ description: "Clockwise, in degrees" })),
      scale: s.optional(Pair("Across and down: [2, 2] is twice as large, [-1, 1] mirrored")),
      skew: s.optional(Pair("Across and down, in degrees")),
      about: s.optional(Pair("What stays in its place; the middle of them all when absent")),
      matrix: s.optional(Six),
    },
    { description: "Scales, skews, turns, then moves them, together" },
  ),
  s.strict(
    {
      do: s.literal("fit"),
      id: s.string(),
      box: s.strict({ x: s.number(), y: s.number(), w: Size("Its width"), h: Size("Its height") }),
    },
    {
      description: "Gives one object another box, in its own coordinates; its line stays as thick",
    },
  ),
  step("style", { ids: Ids, style: StyleSchema }),
  s.strict(
    {
      do: s.literal("set"),
      ids: Ids,
      name: s.optional(s.nullable(Name)),
      hidden: s.optional(s.boolean()),
      locked: s.optional(s.boolean({ description: "Then only `set` changes it" })),
      props: s.optional(Props),
    },
    {
      description: "Its name, whether it is seen or locked, and those of its props that are named",
    },
  ),
  step("group", { ids: Ids, id: s.optional(Id), name: s.optional(Name) }),
  step("ungroup", { ids: Ids }),
  step("duplicate", { ids: Ids, by: s.optional(Pair("How far the copies are; [16, 16]")) }),
  step("order", { ids: Ids, to: s.enum(["front", "back", "up", "down"]) }),
  s.strict(
    {
      do: s.literal("into"),
      id: s.string(),
      parent: Parent,
      above: s.optional(s.string({ description: "Right above this one; at the bottom if absent" })),
    },
    { description: "Puts an object into a group or layer; it stays where it is seen" },
  ),
  s.strict(
    {
      do: s.literal("cut"),
      by: s.string({ description: "The id of the area that is cut out of the others" }),
      ids: s.optional(Ids),
      keep: s.optional(s.boolean({ description: "It stays; else it is gone once it has cut" })),
    },
    {
      description:
        "Cuts one area out of others: of `ids`, or of all that it touches. Each becomes a path, and what nothing is left of is removed",
    },
  ),
  step("align", {
    ids: Ids,
    to: s.enum(["left", "center", "right", "top", "middle", "bottom"]),
  }),
]);
export type Step = Infer<typeof StepSchema>;

// ---- the commands ------------------------------------------------------------------------------

const File = s.string({
  description:
    "The drawing's file, by its URI: resource://…/plan.drawing, a GeoJSON file, …/roads.geojson, or an SVG picture, …/logo.svg",
});
const Count = s.integer({ minimum: 0 });

const NotFound = s.object({ file: s.string() }, { description: 'No drawing "{file}"' });
const NotADrawing = s.object(
  { file: s.string() },
  { description: '"{file}" is no drawing: its name has to end with .drawing, .geojson or .svg' },
);
const Unreadable = s.object(
  { file: s.string(), line: s.number(), reason: s.string() },
  { description: '"{file}" can\'t be read, line {line}: {reason}' },
);
const TooLarge = s.object(
  { file: s.string(), size: s.number(), max: s.number() },
  { description: '"{file}" has {size} MB. Such a file may have {max} MB' },
);
const Reading = s.object(
  { file: s.string(), done: s.number() },
  { description: '"{file}" is large and is being read: {done}% is done. Try again in a moment' },
);
const TooMany = s.object(
  { max: s.number() },
  { description: "More than {max} shapes at once: choose fewer" },
);
const opening = {
  "not-found": NotFound,
  "not-a-drawing": NotADrawing,
  unreadable: Unreadable,
  "too-large": TooLarge,
  reading: Reading,
} as const;
const NoObject = s.object(
  { step: s.number(), id: s.string() },
  { description: 'Step {step}: no object "{id}"' },
);
const BadStep = s.object(
  { step: s.number(), reason: s.string() },
  { description: "Step {step}: {reason}" },
);
const stepping = { "no-object": NoObject, "bad-step": BadStep, "too-many": TooMany } as const;

const Steps = s.array(StepSchema, {
  minItems: 1,
  maxItems: MAX_STEPS,
  description: "The changes, in this order, all of them or none",
});
const Made = s.object({
  file: s.string(),
  changed: s.integer({ minimum: 0, description: "How many objects changed" }),
  ids: s.array(s.array(s.string()), {
    description: "For each step, the objects it made or changed",
  }),
});
export type Edited = Infer<typeof Made>;

export const NewDrawing = command("new", {
  title: "New Drawing",
  description:
    "Makes a drawing: a .drawing or .svg file of shapes, texts and arrows, empty or with what `steps` make. It overwrites no file. Without `file` it gets a free name in the folder in front, and is opened.",
  categories: ["Files"],
  tags: ["drawings.write"],
  keywords: ["draw", "diagram", "sketch", "shape", "picture", "vector", "create"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: s.optional(File),
    folder: s.optional(s.string({ description: "The folder for it, by its URI, without `file`" })),
    name: s.optional(
      s.string({ description: "What it is called there, without its ending, when that is free" }),
    ),
    steps: s.optional(Steps),
  }),
  output: Made,
  errors: {
    "no-place": s.object({ reason: s.string() }, { description: "{reason}" }),
    exists: s.object({ file: s.string() }, { description: '"{file}" exists' }),
    "not-a-drawing": NotADrawing,
    ...stepping,
  },
});

export const ReadDrawing = command("read", {
  title: "Read a Drawing",
  description:
    "Lists the objects of a drawing from the bottom to the top, each with its box in the drawing: all of them, those in a part of it, or some by their ids.",
  categories: ["Files"],
  tags: ["drawings.read"],
  keywords: ["diagram", "shape", "object", "list", "find"],
  access: "read",
  expose: ["agent", "mcp"],
  input: s.strict({
    file: File,
    ids: s.optional(s.array(s.string(), { maxItems: MAX_ROWS, description: "Only these" })),
    box: s.optional(
      s.strict(
        { x: s.number(), y: s.number(), w: s.number(), h: s.number() },
        { description: "Only what is seen in this part of the drawing" },
      ),
    ),
    from: s.optional(s.integer({ minimum: 0, description: "How many to skip" })),
    rows: s.optional(
      s.integer({ minimum: 1, maximum: MAX_ROWS, description: `The most objects; ${ROWS}` }),
    ),
  }),
  output: s.object({
    file: s.string(),
    total: s.integer({ minimum: 0, description: "How many there are in all" }),
    box: s.optional(BoxSchema),
    objects: s.array(
      s.object({
        object: ObjectSchema,
        box: s.optional(BoxSchema),
        cut: s.optional(
          s.boolean({ description: "Its props are long and left out: ask for it by its id" }),
        ),
      }),
    ),
  }),
  errors: { ...opening, "too-many": TooMany },
});
/** What is asked of a drawing, and what it answers. */
export interface Query {
  ids?: string[];
  box?: Infer<typeof BoxSchema>;
  from?: number;
  rows?: number;
}
export interface Listed {
  file: string;
  total: number;
  box?: Infer<typeof BoxSchema>;
  objects: { object: DrawingObject; box?: Infer<typeof BoxSchema>; cut?: boolean }[];
}

export const EditDrawing = command("edit", {
  title: "Change a Drawing",
  description:
    "Changes a drawing in steps: creates, removes, moves, turns, sizes, skews, styles, groups, orders, aligns and cuts its objects. A step may name what one before it made. Read the drawing first for the ids. A GeoJSON file takes areas and lines (rectangle, ellipse, path) without groups and order.",
  categories: ["Files"],
  tags: ["drawings.write"],
  keywords: ["draw", "diagram", "shape", "text", "arrow", "move", "colour", "group", "modify"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File, steps: Steps }),
  output: Made,
  errors: { ...opening, ...stepping },
});

/** The name of the picture that is saved of a drawing ends with this. */
export const PICTURE = ".svg";

export const SaveSvg = command("save-svg", {
  title: "Save a Drawing as SVG",
  description:
    "Writes a drawing as an SVG picture that any browser opens, beside the drawing or where `to` says. It overwrites no file.",
  categories: ["Files"],
  tags: ["drawings.write"],
  keywords: ["export", "picture", "image", "vector", "convert"],
  expose: ["agent", "mcp"],
  input: s.strict({
    file: File,
    to: s.optional(
      s.string({
        description:
          "The picture's URI, ending with .svg; beside the drawing, with its name, if absent",
      }),
    ),
  }),
  output: s.object({ file: s.string({ description: "The picture's URI" }) }),
  errors: {
    ...opening,
    "too-many": TooMany,
    exists: s.object({ file: s.string() }, { description: '"{file}" exists' }),
    "not-svg": s.object(
      { file: s.string() },
      { description: '"{file}" is no name for a picture: it has to end with .svg' },
    ),
  },
});

const Back = s.object({
  file: s.string(),
  changed: s.integer({ minimum: 0, description: "How many objects changed; 0: nothing was left" }),
  ids: s.array(s.string(), { description: "Those of them that are there now" }),
});
export type TakenBack = Infer<typeof Back>;

export const UndoDrawing = command("undo", {
  title: "Undo in a Drawing",
  description:
    "Takes back the caller's own last change of a drawing. What others changed since stays.",
  categories: ["Files"],
  tags: ["drawings.write"],
  keywords: ["revert", "back"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File }),
  output: Back,
  errors: opening,
});
export const RedoDrawing = command("redo", {
  title: "Redo in a Drawing",
  description: "Makes the change again that the caller took back last.",
  categories: ["Files"],
  tags: ["drawings.write"],
  keywords: ["again"],
  expose: ["agent", "mcp"],
  input: s.strict({ file: File }),
  output: Back,
  errors: opening,
});

// ---- for the fragment's views and other fragments ------------------------------------------------

/** Why a file's drawing can't be worked on. */
export type NotOpened =
  | Failed<"not-found", { file: string }>
  | Failed<"not-a-drawing", { file: string }>
  | Failed<"unreadable", { file: string; line: number; reason: string }>
  | Failed<"too-large", { file: string; size: number; max: number }>
  | Failed<"reading", { file: string; done: number }>;
/** It would be about too many at once. */
export type TooManyAtOnce = Failed<"too-many", { max: number }>;
/** Why steps were not made. */
export type NotMade =
  | Failed<"no-object", { step: number; id: string }>
  | Failed<"bad-step", { step: number; reason: string }>
  | TooManyAtOnce;

/** A drawing as a page shows it. */
export interface Opened {
  /** Where its tiles are, among the fragment's routes: `tiles/<key>`, then `/<z>/<x>/<y>`. */
  tiles: string;
  /** And all of it as an SVG picture. */
  picture: string;
  /** How many slots its layers are in: `f0`, `l0`, `g0`, `t0`, `f1`, … */
  slots: number;
  box?: Infer<typeof BoxSchema>;
  /** The part of it that its file is a picture of, when it is one. */
  page?: Infer<typeof BoxSchema>;
  /** Grows with each change. */
  rev: number;
  /** The last changes, by the tiles each made wrong: whoever saw the one before the first of them
   * needs only these anew. */
  recent: { rev: number; tiles: string[] }[];
}

/** The drawings, as their caller may reach them. A change is in the file once it is answered; in a
 * large GeoJSON file some seconds later. */
export interface DrawingsApi {
  /** Reads the file when it changed since. */
  open(file: string): Promise<Opened | NotOpened>;
  create(
    file: string,
    steps: readonly Step[],
  ): Promise<
    | Edited
    | NotMade
    | Failed<"exists", { file: string }>
    | Failed<"not-a-drawing", { file: string }>
  >;
  read(file: string, query: Query): Promise<Listed | NotOpened | TooManyAtOnce>;
  edit(file: string, steps: readonly Step[]): Promise<Edited | NotOpened | NotMade>;
  undo(file: string): Promise<TakenBack | NotOpened>;
  redo(file: string): Promise<TakenBack | NotOpened>;
  /** The drawing as the text of an SVG picture. */
  svg(file: string): Promise<string | NotOpened | TooManyAtOnce>;
  /** Writes its picture: to `to`, or beside it under a name that is free. */
  saveSvg(
    file: string,
    to?: string,
  ): Promise<
    | { file: string }
    | NotOpened
    | TooManyAtOnce
    | Failed<"exists", { file: string }>
    | Failed<"not-svg", { file: string }>
  >;
  /** Files were renamed or moved, their drawings with them: told by the runtime itself. */
  moved(moves: readonly { from: string; to: string }[]): Promise<void>;
}
export const Drawings = adapter<DrawingsApi>("drawings");

// ---- kinds of other fragments ----------------------------------------------------------------------

/** A kind of object that another fragment adds. */
export interface OtherKind {
  /** In English; its translation is the text `kinds.<kind>` of the fragment that adds it. */
  title: string;
  /** What its `props` are. An object lies at `m`, as every other. */
  props: Schema;
  /** A tool in the hand makes it: `from-to`, from one place to another, which are its `props` `from`
   * and `to`, each `{x, y}`; or `at` a place, which is its `m`, with no `props` yet. */
  tool?: {
    /** A Lucide icon. */
    icon: string;
    makes: "from-to" | "at";
  };
}
/** What `complete` says of an object: what is left out stays as it is. */
export interface Completed {
  id: string;
  m?: DrawingObject["m"];
  props?: Record<string, unknown>;
  drawn: DrawnPart[];
}
export interface ObjectKindsApi {
  kinds: Readonly<Record<string, OtherKind>>;
  /** Says what objects of these kinds look like, and sets right what a change left: a door that is
   * beside its wall, a wall that was made longer by its handles. It is given all of them in the
   * drawing and the ids of those that changed or are gone, and answers for those that are to be
   * another than they are. Its answer is part of the change, and is taken back with it. */
  complete(
    objects: readonly DrawingObject[],
    changed: ReadonlySet<string>,
  ): readonly Completed[] | Promise<readonly Completed[]>;
}
/** Provided by any number of fragments on the workspace: `provide(ObjectKinds, …)`. What was worked
 * out is in the file too, so an application without that fragment still shows its objects, and moves
 * them. */
export const ObjectKinds = adapter<ObjectKindsApi>("object-kinds");

// ---- files of other fragments ----------------------------------------------------------------------

/** An object as a file of another format says it: its place among those beside it is where it is in
 * the list. */
export type FormatObject = Omit<DrawingObject, "order">;
export interface FormatRead {
  /** Each after what it is in, and after what it is above. */
  objects: FormatObject[];
  /** What the format has to know again when it writes the file: which of its parts is which object. */
  known: string;
  /** The part of the drawing that the file is a picture of. */
  page?: Infer<typeof BoxSchema>;
}
/** What a format may ask of the drawing. */
export interface FormatHelp {
  /** How wide a line of text is drawn. */
  widthOf(text: string, size: number, weight?: number): number;
}
/** And when it writes: what an object that it has no words for looks like, as SVG, in its own
 * coordinates. */
export interface FormatDraft extends FormatHelp {
  markup(id: string): string;
}
export interface DrawingFormatApi {
  /** What the names of its files end with, such as `.svg`. */
  extension: string;
  /** The text of a new one. */
  empty: string;
  /** `known`: what the last writing answered, while nobody else changed the file. */
  read(
    text: string,
    help: FormatHelp,
    known?: string,
  ): FormatRead | { line: number; reason: string };
  /** `text`, which `known` is of, with what differs in `objects`. */
  write(
    text: string,
    known: string,
    objects: readonly FormatObject[],
    draft: FormatDraft,
  ): { text: string; known: string };
}
/** Provided by any number of fragments on the workspace: files of theirs that the drawing editor and
 * the commands here open and change, each written in its fragment's own way. */
export const DrawingFormats = adapter<DrawingFormatApi>("formats");

/** The editor as a view: another fragment's `.svg` opens in it with `editorRef(EDITOR, uri)`. */
export const EDITOR: string = adapter<unknown>("editor").id;

const ChangedSchema = s.object({
  file: s.string(),
  rev: Count,
  slots: Count,
  /** The tiles that are not as they were, `z/x/y`, of those that anybody asked for. */
  tiles: s.array(s.string()),
});
/** A drawing changed, by whomever. */
export const DrawingChanged = change<Infer<typeof ChangedSchema>>("changed");
