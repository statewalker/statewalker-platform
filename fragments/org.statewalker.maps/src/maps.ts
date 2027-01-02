// The commands of the maps, as their caller: a map is read and written in its file alone, and two
// changes of one file are made one after the other.

import {
  Access,
  type Ctx,
  childUri,
  type Failed,
  failed,
  isFailed,
  nameOf,
  type Workspace,
} from "@statewalker/core.sdk";
import { DescribeLayer, GeoLayers } from "@statewalker/fragment.geo-layers/api";
import { BaseMaps } from "@statewalker/fragment.map-archives/api";
import { FileContent } from "@statewalker/system.files/api";
import {
  type Change,
  EXTENSION,
  MAX_LAYERS,
  MAX_PLACES,
  type NotChanged,
  type NotRead,
} from "./api.js";
import {
  changed,
  EMPTY,
  fileFrom,
  lookAt,
  type MapFile,
  parsed,
  uriOf,
  written,
} from "./map-file.js";

export const isMap = (file: string) => file.toLowerCase().endsWith(EXTENSION);

/** Why a layer's file can't be drawn, in the language of who asks; empty when it can. */
export async function problemOf(ctx: Ctx, opened: unknown): Promise<string> {
  if (!isFailed(opened)) return "";
  const { code, data } = opened["~failed"];
  const english = DescribeLayer.errors?.[code as "not-found"]?.description ?? code;
  return ctx.t(`error.layer.${code}`, english, data as Record<string, unknown>);
}

const may = (ctx: Ctx, file: string, what: "read" | "write") => {
  if (ctx.caller) ctx.get(Access).assert(file, what, ctx);
};

/** The map of `file` as it is in its storage now: what the resource keeps of it is older when a
 * program outside wrote it. */
async function readIn(workspace: Workspace, file: string): Promise<MapFile | NotRead> {
  const name = { file: nameOf(file) };
  if (!isMap(file)) return failed("not-a-map", name);
  const { files, path } = workspace.resource(file).require(FileContent);
  if (!(await files.exists(path))) return failed("not-found", name);
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of files.read(path)) text += decoder.decode(chunk, { stream: true });
  const read = parsed(text + decoder.decode());
  return "reason" in read ? failed("unreadable", { ...name, ...read }) : read;
}

export async function readMap(ctx: Ctx, file: string): Promise<MapFile | NotRead> {
  may(ctx, file, "read");
  return readIn(ctx.workspace, file);
}

const turns = new WeakMap<Workspace, Map<string, Promise<unknown>>>();
/** `work`, once nobody else changes `file`. */
async function inTurn<T>(workspace: Workspace, file: string, work: () => Promise<T>): Promise<T> {
  const all = turns.get(workspace) ?? new Map<string, Promise<unknown>>();
  turns.set(workspace, all);
  const turn = (all.get(file) ?? Promise.resolve()).then(work, work);
  const over = turn.catch(() => {});
  all.set(file, over);
  void over.then(() => all.get(file) === over && all.delete(file));
  return turn;
}

/** Where `area` is, in place of a center and a zoom. */
async function placed(ctx: Ctx, { area, ...change }: Change) {
  if (!area) return change;
  const [best] = await ctx.get(BaseMaps).areas(area, 1);
  return best ? { ...lookAt(best.box), ...change } : failed("no-area", { area });
}

/** The layers that are put, each new one of a file that is one; an address in the map's own project is
 * told as a path. */
async function layersOf(ctx: Ctx, file: string, layers: NonNullable<Change["layers"]>) {
  const out: typeof layers = [];
  for (const layer of layers) {
    // one that is put back may have lost its file
    if (layer.file && layer.id === undefined) {
      const bad = (reason: string) =>
        failed("bad-layer", { file: nameOf(layer.file as string), reason });
      const uri = uriOf(file, layer.file);
      if (!uri) return bad("it is no path in a project");
      const opened = await ctx.get(GeoLayers).open(uri, layer.params);
      if (isFailed(opened) && opened["~failed"].code !== "reading")
        return bad(await problemOf(ctx, opened));
    }
    out.push(layer.file ? { ...layer, file: fileFrom(file, layer.file) } : layer);
  }
  return out;
}

type Made = { ids: string[]; layers: string[]; undo: Change };
async function change(ctx: Ctx, file: string, was: MapFile, wanted: Change) {
  const its = await placed(ctx, wanted);
  if (isFailed(its)) return its as Failed<"no-area", { area: string }>;
  const layers = wanted.layers && (await layersOf(ctx, file, wanted.layers));
  if (isFailed(layers)) return layers as Failed<"bad-layer", { file: string; reason: string }>;
  const made = changed(was, {
    ...(its as Omit<Change, "area">),
    ...(layers && { layers }),
  } as Change);
  if (made === "no-at") return failed("no-at", { file: nameOf(file) });
  if (made === "no-file") return failed("no-file", { file: nameOf(file) });
  if (made === "too-many") return failed("too-many", { max: MAX_PLACES });
  if (made === "too-many-layers") return failed("too-many-layers", { max: MAX_LAYERS });
  await ctx.workspace.resource(file).require(FileContent).write(written(made.file));
  return { ids: made.ids, layers: made.layers, undo: made.undo };
}

export async function changeMap(
  ctx: Ctx,
  file: string,
  wanted: Change,
): Promise<Made | NotChanged> {
  may(ctx, file, "write");
  return inTurn(ctx.workspace, file, async () => {
    const was = await readIn(ctx.workspace, file);
    return isFailed(was) ? (was as NotRead) : change(ctx, file, was as MapFile, wanted);
  });
}

export async function newMap(
  ctx: Ctx,
  file: string,
  wanted: Change,
): Promise<Made | NotChanged | Failed<"exists", { file: string }>> {
  if (!isMap(file)) return failed("not-a-map", { file: nameOf(file) });
  may(ctx, file, "write");
  return inTurn(ctx.workspace, file, async () => {
    if (await ctx.workspace.resource(file).require(FileContent).exists())
      return failed("exists", { file: nameOf(file) });
    const json = { map: 1, center: EMPTY.center, zoom: EMPTY.zoom };
    return change(ctx, file, { json, map: EMPTY }, wanted);
  });
}

/** Where a map goes that nobody gave a folder: the first project that they write in. */
export function firstFolder(ctx: Ctx): string | undefined {
  const level = ctx.get(Access).of({ caller: ctx.caller });
  return ctx.workspace
    .storages()
    .map(({ root }) => root)
    .find((root) => ["write", "admin"].includes(level(root)));
}
/** A file's name made of what a person calls it. */
export const fileOf = (folder: string, name: string) =>
  childUri(
    folder,
    `${name.replace(/\.map\.json$|\.json$/i, "").replace(/[\\/:*?"<>|]+/g, "-")}${EXTENSION}`,
  );
