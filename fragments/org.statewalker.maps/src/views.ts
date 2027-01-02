// The two views of a map's file: its editor, and the map in a note. Both give the page what the file
// holds and where the base maps are; the page asks for those, and changes the file with the command,
// as its member.

import { type Ctx, declare, isFailed, provide, type View, viewType } from "@statewalker/core.sdk";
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
import type { ViewRef } from "@statewalker/core.sdk/views";
import {
  GeoLayers,
  isAsked,
  ID as LAYERS,
  LayerChanged,
  type Opened,
} from "@statewalker/fragment.geo-layers/api";
import { BaseMaps, BaseMapsChanged, type Drawn } from "@statewalker/fragment.map-archives/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import {
  EDITOR,
  EXTENSION,
  ID,
  MAP_EDITOR,
  MAP_NOTE,
  type MapContent,
  NOTE,
  ReadMap,
} from "./api.js";
import { LABELS, type Label } from "./labels.js";
import { type MapFile, uriOf } from "./map-file.js";
import { problemOf as layerProblem, readMap } from "./maps.js";

const { adapter } = declare(ID);
/** What opens a map's file, and what shows one in a note. */
const Editing = adapter<View<ViewRef>>("editor");
const InNote = adapter<View<ViewRef>>("note");

/** What a page is given of a layer beside what the map's file says. What its shapes are, each reader
 * asks as they may: they all see this. */
export interface LayerModel {
  id: string;
  /** Its file. */
  uri: string;
  /** Why it is not drawn. */
  problem: string;
  /** Where its tiles are, asked from the fragment's routes as the page's member. */
  tiles?: string;
  deepest?: number;
  rev: number;
  recent: Opened["recent"];
  /** Its file holds the tiles themselves. */
  made?: Opened["made"];
  /** What its query leaves open. */
  names: string[];
  /** The files it is asked of beside its own, as `markOf` says them: who sees the map may not know
   * of them. */
  reads: string[];
  /** Why there is no answer may tell of what the files hold: who may read them asks for it. */
  asks?: true;
}
let salt: number | undefined;
/** A mark of a file's address that tells two apart, and not which it is: nobody can try names. A view
 * that is brought back is loaded again, with new ones. */
export function markOf(uri: string): string {
  salt ??= crypto.getRandomValues(new Uint32Array(1))[0] as number;
  let [a, b] = [0x811c9dc5 ^ salt, 0x9e3779b9 ^ Math.imul(salt, 0x2545f491)];
  for (let i = 0; i < uri.length; i++) {
    a = Math.imul(a ^ uri.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ uri.charCodeAt(i), 0x85ebca6b);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}
const folderOf = (uri: string) => uri.slice(0, uri.lastIndexOf("/") + 1);
/** Whether what a layer shows may be other when the file `uri` changed, or came. */
const isOf = (layer: LayerModel, uri: string) =>
  layer.uri === uri ||
  layer.reads.includes(markOf(uri)) ||
  // a query may ask each of the data files beside it, and a database there comes first
  (/\.sql$/i.test(layer.uri) &&
    folderOf(layer.uri) === folderOf(uri) &&
    (isAsked(uri) || /\.database\.json$/i.test(uri)));
/** What a page is given. */
export interface MapModel {
  title: string;
  uri: string;
  labels: Record<Label, string>;
  /** Nobody may change the file. */
  locked: boolean;
  /** Why there is no map. */
  problem: string;
  map?: MapContent | null;
  layers: LayerModel[];
  drawn?: Drawn;
}

const problemOf = async (ctx: Ctx, answer: unknown): Promise<string> => {
  if (!isFailed(answer)) return "";
  const { code, data } = answer["~failed"];
  const english = ReadMap.errors?.[code as "not-found"]?.description ?? code;
  return ctx.t(`error.${code}`, english, data as Record<string, unknown>);
};

async function layersOf(ctx: Ctx, uri: string, { map }: MapFile): Promise<LayerModel[]> {
  return Promise.all(
    map.layers.map(async ({ id, file, params }): Promise<LayerModel> => {
      const its = uriOf(uri, file) ?? file;
      const layers = ctx.get(GeoLayers);
      const question = await layers.question(its).catch(() => undefined);
      const opened = await layers.open(its, params);
      // the page shows the shapes by itself once they are read: nobody has to ask again
      const reading = isFailed(opened) && opened["~failed"].code === "reading";
      const asks = isFailed(opened) && opened["~failed"].code === "no-answer";
      const problem = reading
        ? await ctx.t("map.reading", LABELS.reading)
        : asks
          ? await ctx.t("map.noAnswer", LABELS.noAnswer)
          : await layerProblem(ctx, opened);
      const { names = [], reads = [] } = question ?? {};
      const model = {
        ...{ id, uri: its, problem, rev: 0, recent: [], names },
        reads: reads.filter((uri) => uri !== its).map(markOf),
        ...(asks && { asks }),
      };
      if (isFailed(opened)) return model;
      const { tiles, deepest, rev, recent, made } = opened as Opened;
      return {
        ...{ ...model, tiles: `fragment://${LAYERS}/${tiles}`, deepest, rev, recent },
        ...(made && { made }),
      };
    }),
  );
}

/** The layers as they are once all is known. A view that is only being opened is told of no change
 * yet: what changes meanwhile is looked up again. */
export async function layersNow(ctx: Ctx, uri: string, file: MapFile): Promise<LayerModel[]> {
  const changed = new Set<string>();
  const off = ctx.workspace.onPublish((change, payload) => {
    if (change === LayerChanged.id) changed.add((payload as { file: string }).file);
  });
  try {
    for (let tries = 0; ; tries++) {
      changed.clear();
      const layers = await layersOf(ctx, uri, file);
      if (tries > 20 || !layers.some((layer) => changed.has(layer.uri))) return layers;
    }
  } finally {
    off();
  }
}

const shownBy = (type: string, component: string) =>
  viewType({
    type,
    icon: "map",
    data: ["title", "uri", "labels", "locked", "problem", "map", "layers", "drawn"],
    on: [BaseMapsChanged, LayerChanged],
    watches: (object, uri) =>
      watchesOwn(object, uri) ||
      !!(object.data.layers as LayerModel[] | undefined)?.some((layer) => isOf(layer, uri)),
    async load(object, ctx) {
      const { uri } = object.params;
      const resource = ctx.workspace.resource(uri);
      const read = await readMap(ctx, uri);
      const labels = await Promise.all(
        (Object.keys(LABELS) as Label[]).map(async (key) => [
          key,
          await ctx.t(`map.${key}`, LABELS[key]),
        ]),
      );
      const model: MapModel = {
        title: resource.path,
        uri,
        labels: Object.fromEntries(labels),
        locked: resource.mount.require(ProjectFiles).readOnly,
        problem: await problemOf(ctx, read),
        map: isFailed(read) ? null : (read as MapFile).map,
        drawn: await ctx.get(BaseMaps).drawn(),
        // last: it may change as soon as it is known
        layers: isFailed(read) ? [] : await layersNow(ctx, uri, read as MapFile),
      };
      Object.assign(object.data, model);
    },
    components: () => [
      // in a note, its text says what it is
      ...(type === EDITOR
        ? [column("root", ["head", "map"]), ...editorHead(bind("/title"))]
        : [column("root", ["map"])]),
      { id: "map", component },
    ],
  });

export const views = () => [
  provide(Editing, {
    level: "resource",
    extensions: [EXTENSION],
    title: "Map",
    view: Editor,
    priority: 5,
    create: (resource) => ({ open: async () => editorRef(EDITOR, resource.uri) }),
  }),
  provide(InNote, {
    level: "resource",
    extensions: [EXTENSION],
    view: Inline,
    create: (resource) => ({ open: async () => fileRef(NOTE, resource.uri) }),
  }),
  shownBy(EDITOR, MAP_EDITOR),
  shownBy(NOTE, MAP_NOTE),
];
