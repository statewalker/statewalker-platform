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
}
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
    map.layers.map(async ({ id, file }): Promise<LayerModel> => {
      const its = uriOf(uri, file) ?? file;
      const opened = await ctx.get(GeoLayers).open(its);
      // the page shows the shapes by itself once they are read: nobody has to ask again
      const reading = isFailed(opened) && opened["~failed"].code === "reading";
      const problem = reading
        ? await ctx.t("map.reading", LABELS.reading)
        : await layerProblem(ctx, opened);
      const model = { id, uri: its, problem, rev: 0, recent: [] };
      if (isFailed(opened)) return model;
      const { tiles, deepest, rev, recent } = opened as Opened;
      return { ...model, tiles: `fragment://${LAYERS}/${tiles}`, deepest, rev, recent };
    }),
  );
}

const shownBy = (type: string, component: string) =>
  viewType({
    type,
    icon: "map",
    data: ["title", "uri", "labels", "locked", "problem", "map", "layers", "drawn"],
    on: [BaseMapsChanged, LayerChanged],
    watches: (object, uri) =>
      watchesOwn(object, uri) ||
      !!(object.data.layers as LayerModel[] | undefined)?.some((layer) => layer.uri === uri),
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
        layers: isFailed(read) ? [] : await layersOf(ctx, uri, read as MapFile),
        drawn: await ctx.get(BaseMaps).drawn(),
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
