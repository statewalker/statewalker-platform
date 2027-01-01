// The drawing as MapLibre draws it: the vector tiles that the surface names, in the layers that it
// names, and above them, slot by slot, what the page itself draws while a hand moves it. Nothing
// here knows of a pointer or of what is selected.

import {
  addProtocol,
  type GeoJSONSource,
  type LayerSpecification,
  Map as Plan,
  type StyleSpecification,
  setWorkerUrl,
  type VectorTileSource,
} from "maplibre-gl";
import { PASSES, type Part, partsOf } from "../src/model/parts.js";
import type { Scene } from "../src/model/scene.js";
import { SIDE, ZOOM } from "../src/model/tiles.js";
import type { Camera, EditorModel } from "../src/views.js";
import { addFonts } from "./font.js";
import { routed } from "./page.js";

setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);
const FRAGMENT = "fragment";
addProtocol(FRAGMENT, async ({ url }) => {
  const { host, pathname } = new URL(url.replace(FRAGMENT, "http"));
  return { data: await routed(host, pathname.slice(1)) };
});

/** The map is so much larger than what is seen of it, in pixels: a word whose middle is outside is
 * there too. */
export const RIM = 128;
/** How long what was moved waits for the tiles that show it, in ms. */
const PATIENCE = 5000;
const TILES = "tiles";
const LIVE = "live";
const NONE: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

/** Where a place of the drawing is on MapLibre's flat square, which it measures in degrees. */
const onMap = ({ x, y }: { x: number; y: number }): [number, number] => [
  ((x + SIDE / 2) / SIDE) * 180 - 90,
  90 - ((y + SIDE / 2) / SIDE) * 180,
];

/** An object that the page draws, and the slot it is in. */
export interface Live {
  id: string;
  slot: number;
}

function geometryOf(part: Part) {
  if (part.pass === "t") return { type: "Point" as const, coordinates: onMap(part.at) };
  if (part.pass === "l")
    return { type: "MultiLineString" as const, coordinates: part.lines.map((l) => l.map(onMap)) };
  const closed = (ring: { x: number; y: number }[]) => {
    const points = ring.map(onMap);
    return [...points, ...points.slice(0, 1)];
  };
  return { type: "MultiPolygon" as const, coordinates: part.areas.map((a) => a.map(closed)) };
}

/** What a drawing's surface says of its tiles. */
export type Shown = Pick<EditorModel, "tiles" | "layers" | "slots" | "changed">;

/** What draws: a test has one of its own. */
export interface Board {
  look(camera: Camera): void;
  /** The surface says something new. */
  show(shown: Shown): void;
  /** Draws `live` of `scene` itself; `instead`: their tiles don't meanwhile. */
  draw(live: readonly Live[], scene: Scene, instead: boolean): void;
  /** The tiles don't draw these until they are told of others or of none: one is being written, or
   * they are rubbed out. */
  without(...ids: string[]): void;
  /** When the tiles show the change `rev`. */
  shown(rev: number): Promise<void>;
  /** The tiles draw all again: at once, or when they show the change `rev`. */
  settle(rev?: number): Promise<void>;
  resize(): void;
  dispose(): void;
}

export function boardOn(host: HTMLElement, first: Shown, failed: () => void): Board {
  let shown = first;
  /** What the tiles were asked for: the surface's values may change in place. */
  let asked = { url: first.tiles?.url, rev: first.changed.rev };
  let zoom = 1;
  /** The slots that have their layers, and those among them that the page draws in now. */
  let slots = 0;
  const lively = new Set<number>();
  const hidden = new Map<string, number>();
  let absent: readonly string[] = [];
  /** Counts what the page draws, so that what waits knows it is over. */
  let turn = 0;
  const waiting = new Set<() => void>();

  const layersOf = (from: number, to: number): LayerSpecification[] => {
    const out: unknown[] = [];
    for (let slot = from; slot < to; slot++)
      for (const source of [TILES, LIVE])
        for (const layer of shown.layers)
          out.push({
            ...layer,
            id: `${source}-${slot}-${layer.id}`,
            source,
            ...(source === TILES
              ? { "source-layer": `${layer.id}${slot}` }
              : {
                  filter: ["all", ["==", ["get", "slot"], slot], ["==", ["get", "pass"], layer.id]],
                  layout: { ...layer.layout, visibility: "none" },
                }),
          });
    return out as LayerSpecification[];
  };
  const { url = "", deepest = 0 } = first.tiles ?? {};
  addFonts();
  let plan: Plan;
  try {
    plan = new Plan({
      container: host,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      maxZoom: 22,
      canvasContextAttributes: { antialias: true },
      style: {
        version: 8,
        // flat, and no wider than it is
        projection: { type: "identity" },
        sources: {
          [TILES]: { type: "vector", tiles: [url], maxzoom: deepest, promoteId: "id" },
          [LIVE]: { type: "geojson", data: NONE },
        },
        layers: layersOf(0, first.slots),
      } as unknown as StyleSpecification,
    });
  } catch {
    failed();
    return {
      look: () => {},
      show: () => {},
      draw: () => {},
      without: () => {},
      shown: async () => {},
      settle: async () => {},
      resize: () => {},
      dispose: () => {},
    };
  }
  slots = first.slots;
  plan.on("error", ({ error }) => console.warn("The drawing:", error?.message));
  /** What is asked of the style before it is there waits, in its order. */
  let ready = false;
  const later: (() => void)[] = [];
  const styled = (work: () => void) => {
    if (ready) work();
    else later.push(work);
  };
  plan.once("load", () => {
    ready = true;
    for (const work of later.splice(0)) work();
  });

  const tiles = () => plan.getSource(TILES) as VectorTileSource;
  const live = () => plan.getSource(LIVE) as GeoJSONSource;
  const hide = (id: string, slot: number, out: boolean) => {
    for (const pass of PASSES) {
      const its = { source: TILES, sourceLayer: `${pass}${slot}`, id };
      if (out) plan.setFeatureState(its, { out });
      else plan.removeFeatureState(its);
    }
  };
  /** The layers of what the page draws are there only meanwhile: going to and fro between two sources
   * costs more than all else. */
  const enliven = (now: ReadonlySet<number>) => {
    for (const slot of new Set([...lively, ...now])) {
      if (lively.has(slot) === now.has(slot)) continue;
      for (const { id } of shown.layers)
        plan.setLayoutProperty(
          `${LIVE}-${slot}-${id}`,
          "visibility",
          now.has(slot) ? "visible" : "none",
        );
      if (now.has(slot)) lively.add(slot);
      else lively.delete(slot);
    }
  };
  const settled = () => {
    enliven(new Set());
    for (const [id, slot] of hidden) hide(id, slot, false);
    hidden.clear();
    live().setData(NONE);
  };
  /** Once `check` holds, looked at when a tile comes and when the surface says something. */
  const until = (check: () => boolean) =>
    new Promise<void>((resolve) => {
      const look = () => {
        if (!check()) return;
        clearTimeout(timer);
        over();
      };
      const over = () => {
        waiting.delete(look);
        plan.off("sourcedata", look);
        resolve();
      };
      const timer = setTimeout(over, PATIENCE);
      waiting.add(look);
      plan.on("sourcedata", look);
      look();
    });

  return {
    look(camera) {
      zoom = camera.zoom;
      plan.jumpTo({ center: onMap(camera), zoom: ZOOM + Math.log2(zoom) });
    },
    show(next) {
      shown = next;
      if (!next.tiles) return;
      const was = asked;
      const { url } = next.tiles;
      const { slots: count } = next;
      const { rev } = next.changed;
      const since = next.changed.recent.filter((c) => c.rev > was.rev);
      asked = { url, rev };
      styled(() => {
        if (count > slots) {
          for (const layer of layersOf(slots, count)) plan.addLayer(layer);
          slots = count;
        }
        if (url !== was.url) tiles().setTiles([url]);
        else if (rev === was.rev) return;
        // one change after another, or else all of them anew
        else if (since[0]?.rev !== was.rev + 1 || since.at(-1)?.rev !== rev)
          tiles().setTiles([url]);
        else {
          const wrong = new Set(since.flatMap((c) => c.tiles));
          if (wrong.size)
            plan.refreshTiles(
              TILES,
              Array.from(wrong, (name) => {
                const [z, x, y] = name.split("/").map(Number) as [number, number, number];
                return { z, x, y };
              }),
            );
        }
        for (const look of [...waiting]) look();
      });
    },
    draw(all, scene, instead) {
      turn++;
      const features = all.flatMap(({ id, slot }) => {
        const node = scene.get(id);
        if (!node) return [];
        return partsOf(node, scene, zoom).map((part) => ({
          type: "Feature" as const,
          properties: { slot, pass: part.pass, ...part.paint },
          geometry: geometryOf(part),
        }));
      });
      styled(() => {
        enliven(new Set(all.map(({ slot }) => slot)));
        live().setData({ type: "FeatureCollection", features });
        const out = new Map(instead ? all.map(({ id, slot }) => [id, slot]) : []);
        for (const [id, slot] of hidden) if (!out.has(id)) hide(id, slot, false);
        for (const [id, slot] of out) if (!hidden.has(id)) hide(id, slot, true);
        hidden.clear();
        for (const [id, slot] of out) hidden.set(id, slot);
      });
    },
    without(...ids) {
      styled(() => {
        const was = absent;
        absent = ids;
        for (let slot = 0; slot < slots; slot++) {
          for (const id of was) if (!ids.includes(id) && !hidden.has(id)) hide(id, slot, false);
          for (const id of ids) if (!was.includes(id)) hide(id, slot, true);
        }
      });
    },
    shown: (rev) => until(() => shown.changed.rev >= rev && ready && plan.areTilesLoaded()),
    async settle(rev) {
      const mine = ++turn;
      if (rev !== undefined)
        await until(
          () => mine !== turn || (shown.changed.rev >= rev && ready && plan.areTilesLoaded()),
        );
      if (mine === turn) styled(settled);
    },
    resize: () => void plan.resize(),
    dispose() {
      turn++;
      for (const look of [...waiting]) look();
      plan.remove();
    },
  };
}
