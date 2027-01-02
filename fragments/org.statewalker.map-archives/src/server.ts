// The server part: what is in the store, who may add to it and delete from it, and the routes that a
// page draws a map with. The store is the host's, shared by all its applications, so what may be done
// there depends on what the caller is to the host, not on their place in this application.

import {
  type BigFiles,
  changed,
  defineServer,
  type Failed,
  type ForwardedRequest,
  type ForwardedResponse,
  failed,
  isFailed,
  type ServerContext,
  type ServerOf,
} from "@statewalker/core.sdk";
import type { DownloadTexts } from "@statewalker/core.sdk/big-files";
import {
  type Area,
  type BaseMapsApi,
  BaseMapsChanged,
  type Box,
  DEEPEST,
  DETAIL,
  type Drawn,
  FLAVORS,
  type Flavor,
  type NotPlanned,
  type Planned,
  type Region,
  type Wanted,
  WORLD_DETAIL,
} from "./api.js";
import { Archives, fileOf, forgetLoading, idOf, noteLoading } from "./archives.js";
import { areaNamed, areasNamed, nameOf } from "./areas.js";
import { glyphsOf, licenseOf, PUBLIC_ASSETS, spriteOf } from "./assets.js";
import { RegionFlow } from "./flow.js";
import { metadataOf, openSource, planRegion, type Source } from "./plan.js";
import { findWorld, readerOf, type World } from "./source.js";
import { styleJson } from "./style.js";
import { countOf, soundBox } from "./world.js";

/** What the settings and the caller's language say. */
export interface Given {
  source?: string;
  assets?: string;
  /** The job's title, and what it says when the download can't go on. */
  title?: string;
  texts?: DownloadTexts;
}
type Want = Wanted & { name?: string };

/** The most tiles of one base map, in millions: its plan is made in memory. */
const MILLIONS = 1;
const CREDITS = "© OpenStreetMap contributors · Protomaps";

const archives = new WeakMap<BigFiles, Archives>();
/** The store's files, one object as long as the instance is awake. */
const stores = new WeakMap<object, BigFiles>();
function storeOf(ctx: ServerContext): { files: BigFiles; its: Archives } | undefined {
  const files = stores.get(ctx.storage) ?? ctx.bigFiles;
  if (!files) return undefined;
  stores.set(ctx.storage, files);
  const its = archives.get(files) ?? new Archives(files);
  archives.set(files, its);
  return { files, its };
}

const standing = async (ctx: ServerContext) => (await ctx.standing?.()) ?? "person";

interface Made extends Planned {
  id: string;
  world: World;
}

/** What `wanted` is, and the world's tiles of it. */
async function planned(ctx: ServerContext, wanted: Want, given: Given): Promise<Made | NotPlanned> {
  const store = storeOf(ctx);
  if (!store) return failed("no-store", {});
  const who = await standing(ctx);
  if (who === "visitor") return failed("not-allowed", {});
  if ((given.source || given.assets) && who !== "keeper") return failed("keepers-source", {});
  let area: Area | undefined;
  if (wanted.area !== undefined && !wanted.box) {
    area = areaNamed(wanted.area);
    if (!area) return failed("no-area", { area: wanted.area });
  }
  const box = area?.box ?? soundBox(wanted.box ?? []);
  if (!box) return failed("no-box", {});
  const whole = box[2] - box[0] > 359 && box[3] - box[1] > 160;
  const detail = Math.min(wanted.detail ?? (whole ? WORLD_DETAIL : DETAIL), DEEPEST);
  // what the box touches, before anything is asked of anyone
  const most = countOf(box, detail);
  if (most > MILLIONS * 1e6)
    return failed("too-large", { tiles: Math.ceil(most / 1e5) / 10, max: MILLIONS });
  const name = wanted.name?.trim() || area?.name || nameOf(box) || box.join(", ");
  let world: World | undefined;
  try {
    world = await findWorld(given.source);
    const read = readerOf(world, undefined, given.texts);
    const source = await openSource(read);
    const plan = await planRegion(read, source, box, detail);
    if (!plan.tiles) return failed("empty", {});
    const made = await dayOf(source);
    const here = await store.its.having(box, plan.detail, made);
    return {
      id: await idOf(box, plan.detail, world.version),
      world,
      name,
      box,
      detail: plan.detail,
      tiles: plan.tiles,
      bytes: plan.size + (await sizeOfFront(plan)),
      made,
      from: new URL(world.url).host,
      ...(here ? { here: here.name } : {}),
    };
  } catch (e) {
    const url = world?.url ?? given.source;
    const host = url && URL.canParse(url) ? new URL(url).host : (url ?? "build.protomaps.com");
    return failed("no-source", { host, reason: (e as Error).message });
  }
}
const sizeOfFront = async (plan: { front(): Promise<Uint8Array> }) => (await plan.front()).length;

/** Of which day its data is. */
async function dayOf(source: Source): Promise<string> {
  const said = (await metadataOf(source))["planetiler:osm:osmosisreplicationtime"];
  return typeof said === "string" ? said.slice(0, 10) : "";
}

/** What a page may keep: the address is another once the base maps are others. */
const KEEP = "private, max-age=604800, immutable";
const answer = (
  type: string,
  body: Uint8Array | string | undefined,
  cache = KEEP,
): ForwardedResponse =>
  body === undefined
    ? { status: 404, headers: { "cache-control": "no-store" } }
    : {
        headers: {
          "content-type": type,
          "cache-control": cache,
          "x-content-type-options": "nosniff",
        },
        body,
      };

const methods = {
  async drawn(ctx): Promise<Drawn> {
    const { regions, rev } = (await storeOf(ctx)?.its.ready()) ?? { regions: [], rev: "none" };
    const box = regions.reduce<Box | undefined>(
      (all, { box: b }) =>
        all
          ? [
              Math.min(all[0], b[0]),
              Math.min(all[1], b[1]),
              Math.max(all[2], b[2]),
              Math.max(all[3], b[3]),
            ]
          : b,
      undefined,
    );
    return {
      rev,
      regions: regions.length,
      ...(box ? { box } : {}),
      deepest: Math.max(0, ...regions.map((r) => r.detail)),
      credits: CREDITS,
    };
  },

  async list(ctx): Promise<Region[]> {
    const store = storeOf(ctx);
    if (!store) return [];
    const [{ regions }, loading] = await Promise.all([store.its.ready(true), store.its.loading()]);
    // one that was noted last before its host stopped is here all the same
    return [...loading.filter((l) => !regions.some((r) => r.id === l.id)), ...regions];
  },

  areas: async (_ctx, text: string, rows?: number): Promise<Area[]> => areasNamed(text, rows),

  async may(ctx) {
    const who = storeOf(ctx) ? await standing(ctx) : "visitor";
    return { add: who !== "visitor", remove: who === "keeper" };
  },

  async plan(ctx, wanted: Wanted, given: Given = {}): Promise<Planned | NotPlanned> {
    const made = await planned(ctx, wanted, given);
    if (isFailed(made)) return made as NotPlanned;
    const { id: _id, world: _world, ...plan } = made as Made;
    return plan;
  },

  async download(
    ctx,
    wanted: Want,
    given: Given = {},
  ): Promise<{ job: string; region: Region } | NotPlanned | Failed<"exists", { name: string }>> {
    const made = await planned(ctx, wanted, given);
    if (isFailed(made)) return made as NotPlanned;
    const { id, world, here: _here, from: _from, ...note } = made as Made;
    const store = storeOf(ctx);
    if (!store || !ctx.jobs) throw new Error("This host runs no jobs");
    // what is on its way first: it may be here a moment later
    const loading = (await store.its.loading()).find((l) => l.id === id);
    const there = loading ?? (await store.its.having(note.box, note.detail, note.made));
    if (there) return failed("exists", { name: there.name });
    const { bytes, ...rest } = note;
    await noteLoading(store.files, id, note, bytes);
    const job = await ctx.jobs
      .start(RegionFlow, {
        title: (given.title ?? "{name}").replace("{name}", note.name),
        params: {
          id,
          ...note,
          world,
          assets: given.assets || PUBLIC_ASSETS,
          ...(given.texts ? { texts: given.texts } : {}),
        },
      })
      .catch(async (e) => {
        await forgetLoading(store.files, id);
        throw e;
      });
    return { job, region: { id, ...rest, bytes, state: "loading", job } };
  },

  async remove(ctx, id: string) {
    const store = storeOf(ctx);
    const region = (await store?.its.ready(true))?.regions.find((r) => r.id === id);
    if (!store || !region) return failed("not-found", { id });
    if ((await standing(ctx)) !== "keeper") return failed("not-a-keeper", undefined);
    await store.files.delete(fileOf(id));
    await store.its.ready(true);
    ctx.emit(changed(BaseMapsChanged, {}));
    return true as const;
  },

  /** A job says that something is on its way, or here. */
  async told(ctx): Promise<void> {
    await storeOf(ctx)?.its.ready(true);
    ctx.emit(changed(BaseMapsChanged, {}));
  },

  /** `tiles/<rev>/<z>/<x>/<y>`, `styles/<rev>/<flavor>/<language>.json`, `fonts/<font>/<range>.pbf`,
   * `sprites/<name>`, `licenses/<name>`. They hold nothing of anybody's own, so whoever may open the
   * application may ask for them. */
  async fetch(ctx, { method, path }: ForwardedRequest): Promise<ForwardedResponse> {
    const store = storeOf(ctx);
    if (!store || ctx.key !== undefined) return { status: 404 };
    if (method !== "GET") return { status: 405 };
    const [what, ...rest] = path.split("/").map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return "";
      }
    });
    const [a = "", b = "", c = "", d = ""] = rest;
    if (what === "tiles" && rest.length === 4) {
      const [z, x, y] = [b, c, d].map((n) => (/^\d{1,5}$/.test(n) ? Number(n) : Number.NaN)) as [
        number,
        number,
        number,
      ];
      const side = 2 ** z;
      if (!(z <= DEEPEST && x < side && y < side)) return { status: 404 };
      const tile = await store.its.tile(z, x, y);
      if (tile === null) return { status: 204, headers: { "cache-control": KEEP } };
      return answer("application/vnd.mapbox-vector-tile", tile);
    }
    if (what === "styles" && rest.length === 3) {
      const language = /^([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\.json$/.exec(c)?.[1];
      if (!language || !FLAVORS.includes(b as Flavor)) return { status: 404 };
      const style = styleJson(b as Flavor, language, await methods.drawn(ctx));
      return answer("application/json", JSON.stringify(style));
    }
    if (what === "fonts" && rest.length === 2 && b.endsWith(".pbf"))
      return answer("application/x-protobuf", await glyphsOf(store.files, a, b.slice(0, -4)));
    if (what === "sprites" && rest.length === 1)
      return answer(
        a.endsWith(".png") ? "image/png" : "application/json",
        await spriteOf(store.files, a),
      );
    if (what === "licenses" && rest.length === 1)
      return answer("text/plain; charset=utf-8", await licenseOf(store.files, a));
    return { status: 404 };
  },
} satisfies ServerOf<
  Omit<BaseMapsApi, "plan" | "download"> & {
    plan(wanted: Wanted, given?: Given): ReturnType<BaseMapsApi["plan"]>;
    download(wanted: Want, given?: Given): ReturnType<BaseMapsApi["download"]>;
  }
>;

export const server = defineServer(methods, { workflows: { region: RegionFlow } });
