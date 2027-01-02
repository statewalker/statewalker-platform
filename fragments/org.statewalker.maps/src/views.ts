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
import type { MapFile } from "./map-file.js";
import { readMap } from "./maps.js";

const { adapter } = declare(ID);
/** What opens a map's file, and what shows one in a note. */
const Editing = adapter<View<ViewRef>>("editor");
const InNote = adapter<View<ViewRef>>("note");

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
  drawn?: Drawn;
}

const problemOf = async (ctx: Ctx, answer: unknown): Promise<string> => {
  if (!isFailed(answer)) return "";
  const { code, data } = answer["~failed"];
  const english = ReadMap.errors?.[code as "not-found"]?.description ?? code;
  return ctx.t(`error.${code}`, english, data as Record<string, unknown>);
};

const shownBy = (type: string, component: string) =>
  viewType({
    type,
    icon: "map",
    data: ["title", "uri", "labels", "locked", "problem", "map", "drawn"],
    on: [BaseMapsChanged],
    watches: watchesOwn,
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
