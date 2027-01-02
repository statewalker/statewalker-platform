// The editor of `.drawing` files, as two surfaces. The one everybody shares says where the vector
// tiles are, how their layers are drawn and which tiles a change made wrong; the page's MapLibre
// draws from that alone. The other is a connection's own: where it looks, what is selected, and what
// the hand moves. The page writes the camera as it goes, and everything else is an action here.

import {
  Access,
  type Ctx,
  changeWhen,
  declare,
  fail,
  isFailed,
  provide,
  type Rendition,
  type View,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  fileRef,
  Inline,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import { connectionViewId, type ViewRef } from "@statewalker/core.sdk/views";
import { DEEPEST } from "@statewalker/geo.shape-tiles";
import { OpenResource, Picture, ProjectFiles } from "@statewalker/system.files/api";
import {
  DrawingChanged,
  Drawings,
  EDITOR,
  EditDrawing,
  EXTENSION,
  hasShapes,
  ID,
  type NotOpened,
  RedoDrawing,
  SaveSvg,
  SHAPES,
  type Step,
  UndoDrawing,
  VECTOR_MAP,
  VECTOR_NOTE,
} from "./api.js";
import { Hands } from "./drawings.js";
import type { Lifted, Look, Made, Press } from "./hand.js";
import { LABELS, type Label } from "./labels.js";
import { LAYERS, type SlotLayer } from "./layers.js";
import type { Keys } from "./model/gestures.js";
import type { Box, Point } from "./model/matrix.js";
import { type NamedKind, namesOf } from "./others.js";

const { adapter } = declare(ID);
const Drawing = adapter<View<ViewRef>>("editor");
const InNote = adapter<View<ViewRef>>("note");
const AsPicture = adapter<View<Rendition & { body: string }>>("picture");

export { EDITOR };
export const NOTE = InNote.id;
export const HAND = `${EDITOR}-hand`;

/** Where a page looks: the middle of what it sees, and pixels in a unit. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

/** The shared surface's model. */
export interface EditorModel {
  title: string;
  uri: string;
  labels: Record<Label, string>;
  /** Nobody may change the file. */
  locked: boolean;
  /** It is a file of very many shapes: it has no groups, no order to change and no words. */
  shapes: boolean;
  /** The kinds of objects that other fragments add, in the reader's language. */
  kinds: readonly NamedKind[];
  /** Why there is no drawing. */
  problem: string;
  /** Where the tiles are: `fragment://<fragment>/<path>` is asked from the fragment's routes as the
   * page's member, and any other address as it is. */
  tiles?: { url: string; deepest: number };
  /** And where its picture is. */
  picture?: string;
  /** The layers of one slot, and how many slots there are. */
  layers: readonly SlotLayer[];
  slots: number;
  box?: Box;
  /** The page of a file that is a picture: what is beside it isn't seen elsewhere. */
  page?: Box;
  changed: { rev: number; recent: { rev: number; tiles: string[] }[] };
}

/** A connection's own model. `n` is the page's number of a drag: it may have begun another since. */
export interface HandModel {
  camera: Camera;
  ids: string[];
  /** The group gone into. */
  inGroup?: string;
  selected?: Look["selected"];
  list?: Look["list"];
  /** The change that `selected` and `list` show. */
  rev?: number;
  /** What the page moves now, until it is dropped. */
  lifted?: (Lifted & { n: number }) | null;
  /** The ink that the eraser came over, until it is lifted. */
  rubbed?: { n: number; ids: string[] } | null;
  /** The last drop: `rev` shows it, when it changed anything. */
  dropped?: { n: number; rev?: number };
}

/** What an adapter answered, or the error it says, as the command declares it. */
function made<T>(answer: T): Exclude<T, { readonly "~failed": unknown }> {
  if (isFailed(answer)) {
    const { code, data } = answer["~failed"];
    fail(EditDrawing, code as "not-found", data as { file: string });
  }
  return answer as Exclude<T, { readonly "~failed": unknown }>;
}

const problemOf = async (ctx: Ctx, answer: unknown): Promise<string> => {
  if (!isFailed(answer)) return "";
  const { code, data } = answer["~failed"];
  const english = EditDrawing.errors?.[code as "not-found"]?.description ?? code;
  return ctx.t(`error.${code}`, english, data as Record<string, unknown>);
};

/** A drawing as a page shows it: in a tab of its own (`EDITOR`), or in a note (`NOTE`), where its
 * picture stands until somebody works in it. */
const shownBy = (type: string, component: string) =>
  viewType({
    type,
    icon: "shapes",
    data: [
      "title",
      "uri",
      "labels",
      "locked",
      "shapes",
      "kinds",
      "problem",
      "tiles",
      "picture",
      "layers",
      "slots",
      "box",
      "page",
      "changed",
    ],
    on: [changeWhen(DrawingChanged, ({ file }, { uri }) => file === uri)],
    watches: watchesOwn,
    async load(object, ctx) {
      const { uri } = object.params;
      const resource = ctx.workspace.resource(uri);
      const labels = await Promise.all(
        (Object.keys(LABELS) as Label[]).map(async (key) => [
          key,
          await ctx.t(`drawing.${key}`, LABELS[key]),
        ]),
      );
      const opened = await ctx.get(Drawings).open(uri);
      const model: EditorModel = {
        title: resource.path,
        uri,
        labels: Object.fromEntries(labels),
        locked: resource.mount.require(ProjectFiles).readOnly,
        shapes: hasShapes(uri),
        kinds: hasShapes(uri) ? [] : await namesOf(ctx.workspace),
        problem: await problemOf(ctx, opened),
        layers: LAYERS,
        slots: 0,
        changed: { rev: 0, recent: [] },
      };
      if (!isFailed(opened)) {
        const { tiles, picture, slots, box, page, rev, recent } = opened as Exclude<
          typeof opened,
          NotOpened
        >;
        Object.assign(model, {
          tiles: { url: `fragment://${ID}/${tiles}/{z}/{x}/{y}`, deepest: DEEPEST },
          picture: `fragment://${ID}/${picture}`,
          // never fewer than a page has: it would take layers away and add them again
          slots: Math.max(slots, object.data.slots ?? 1),
          box,
          page,
          changed: { rev, recent },
        });
      }
      Object.assign(object.data, { tiles: null, picture: null, box: null, page: null }, model);
    },
    components: () => [
      // in a note, its text says what it is
      ...(type === EDITOR
        ? [column("root", ["head", "map"]), ...editorHead(bind("/title"))]
        : [column("root", ["map"])]),
      { id: "map", component },
    ],
    actions: {
      /** A page begins to work here: it gets a surface of its own. */
      async open({ object, input, by, ctx }) {
        const { uri } = object.params;
        ctx.get(Access).assert(uri, "read", ctx);
        const all = ctx.get(Views);
        const id = connectionViewId(object.id, by);
        if (!(await all.get(id)))
          await all.open({ id, type: HAND, of: object.id, client: by, params: { uri } });
        await all.update(id, { camera: cameraOf(input.camera) });
      },
    },
  });

export const views = () => [
  provide(Drawing, {
    level: "resource",
    extensions: [EXTENSION, SHAPES],
    title: "Drawing",
    view: Editor,
    priority: 5,
    create: (resource) => ({ open: async () => editorRef(EDITOR, resource.uri) }),
  }),

  provide(InNote, {
    level: "resource",
    extensions: [EXTENSION, SHAPES],
    view: Inline,
    create: (resource) => ({ open: async () => fileRef(NOTE, resource.uri) }),
  }),
  provide(AsPicture, {
    level: "resource",
    extensions: [EXTENSION, SHAPES],
    view: Picture,
    create: (resource) => ({
      async open() {
        const body = made(
          await resource.workspace.requireFor(Drawings, undefined).svg(resource.uri),
        );
        // on its paper: where it is shown may be dark
        return {
          mime: "image/svg+xml",
          body: body.replace("<svg", '<svg style="background:#fff"'),
        };
      },
    }),
  }),

  shownBy(EDITOR, VECTOR_MAP),
  shownBy(NOTE, VECTOR_NOTE),

  viewType({
    type: HAND,
    continuous: ["camera"],
    data: ["ids", "inGroup", "selected", "list", "rev", "lifted", "dropped", "rubbed"],
    on: [changeWhen(DrawingChanged, ({ file }, { uri }) => file === uri)],
    async load({ data, params }, ctx) {
      const look = await ctx.get(Hands).look(params.uri, data.ids ?? [], data.rev);
      if (isFailed(look)) {
        Object.assign(data, { ids: [], selected: null, list: null, lifted: null });
        return;
      }
      const { rev, selected, list } = look as Look;
      Object.assign(data, { rev, selected, ids: selected.ids, ...(list && { list }) });
    },
    components: () => [],
    actions: {
      /** A hand comes down: what it takes is selected, and can be moved. */
      async press({ object, input, ctx }) {
        const { data, params } = object;
        const on = {
          ...input.on,
          ids: data.ids ?? [],
          inGroup: data.inGroup ?? undefined,
        } as Press;
        const { ids, lifted, only, out } = made(await ctx.get(Hands).press(params.uri, on));
        if (out) data.inGroup = null;
        Object.assign(data, { ids, lifted: lifted ? { ...lifted, n: input.n, only } : null });
      },
      /** Other keys are held now. */
      async keys({ object, input, ctx }) {
        const { lifted } = object.data;
        if (lifted?.n !== input.n) return;
        const keys = input.keys as Keys;
        const { reach } = made(await ctx.get(Hands).reach(object.params.uri, lifted.grab, keys));
        object.data.lifted = reach ? { ...lifted, keys, reach } : null;
      },
      /** The hand lets go: at a place, or where it came down. */
      async drop({ object, input, ctx }) {
        const { data, params } = object;
        const { lifted } = data;
        if (lifted?.n !== input.n) return;
        data.lifted = null;
        data.dropped = { n: input.n };
        if (!input.at) {
          if (lifted.only) data.ids = [lifted.only];
          return;
        }
        const { at, way, keys } = input as { at: Point; way?: string; keys: Keys };
        const drop = { grab: lifted.grab, keys, at, way };
        const { changed, ids, rev } = made(await ctx.get(Hands).drop(params.uri, drop));
        if (!changed) return;
        data.ids = [...new Set(ids.flat())];
        data.dropped = { n: input.n, rev };
      },
      /** Makes what the page drew by itself: a text, a path. */
      async make({ object, input, ctx }) {
        const { data, params } = object;
        const { kind, style, props, m } = input as Pick<Made, "kind" | "style" | "props" | "m">;
        const what = {
          ...{ kind, props, m, ids: data.ids ?? [] },
          ...(style && { style }),
          ...(data.inGroup && { inGroup: data.inGroup }),
        };
        const { ids } = made(await ctx.get(Hands).make(params.uri, what));
        // who writes goes on writing
        if (kind !== "ink") data.ids = ids.flat();
      },
      /** The eraser comes over a part of its way; `over`: it is lifted, and takes the ink away. */
      async rub({ object, input, ctx }) {
        const { data, params } = object;
        const { n, way, by, over } = input as { n: number; way: Point[]; by: number; over?: true };
        const had = data.rubbed?.n === n ? data.rubbed.ids : [];
        const { ids } = made(await ctx.get(Hands).rubbed(params.uri, way, by));
        const all = [...new Set([...had, ...ids])];
        data.rubbed = over ? null : { n, ids: all };
        if (!over || !all.length) return;
        // somebody else may have taken one away meanwhile
        const { selected } = made(await ctx.get(Hands).look(params.uri, all));
        if (selected.ids.length)
          await ctx.command(EditDrawing)({
            file: params.uri,
            steps: [{ do: "remove", ids: selected.ids }],
          });
      },
      /** The drawing as a picture beside it, which is opened. */
      async saveSvg({ object, ctx }) {
        const { file } = await ctx.command(SaveSvg)({ file: object.params.uri });
        await ctx.command(OpenResource)({ uri: file });
      },
      /** Selects `ids`, or what lies in `box`; with `more`, beside what is selected; with `out`, out
       * of the group gone into. */
      async select({ object, input, ctx }) {
        const { data, params } = object;
        const ids = input.box
          ? made(
              await ctx.get(Hands).within(params.uri, input.box as Box, data.inGroup ?? undefined),
            ).ids
          : (input.ids as string[]);
        data.ids = input.more ? [...new Set([...(data.ids ?? []), ...ids])] : ids;
        if (!data.ids.length || input.out) data.inGroup = null;
      },
      /** Goes into the group selected, at a place. */
      async enter({ object, input, ctx }) {
        const { data, params } = object;
        const { one, ids } = (data.selected ?? { ids: [] }) as Look["selected"];
        if (!one?.holds || !ids[0]) return;
        const { at, zoom } = input as { at: Point; zoom: number };
        const { id } = made(await ctx.get(Hands).enter(params.uri, ids[0], at, zoom));
        if (id) Object.assign(data, { inGroup: ids[0], ids: [id] });
      },
      /** Makes steps, as the command does; with `take`, what they made is selected. */
      async edit({ object, input, ctx }) {
        const { ids } = await ctx.command(EditDrawing)({
          file: object.params.uri,
          steps: input.steps as Step[],
        });
        if (input.take) object.data.ids = [...new Set(ids.flat())];
      },
      async undo({ object, ctx }) {
        const { ids } = await ctx.command(UndoDrawing)({ file: object.params.uri });
        if (ids.length) object.data.ids = ids;
      },
      async redo({ object, ctx }) {
        const { ids } = await ctx.command(RedoDrawing)({ file: object.params.uri });
        if (ids.length) object.data.ids = ids;
      },
    },
  }),
];

/** What a page says of where it looks; where the drawing's middle is, when it says nothing sound. */
function cameraOf(said: unknown): Camera {
  const { x = 0, y = 0, zoom = 1 } = (said ?? {}) as Partial<Camera>;
  return [x, y, zoom].every(Number.isFinite) && zoom > 0 ? { x, y, zoom } : { x: 0, y: 0, zoom: 1 };
}
