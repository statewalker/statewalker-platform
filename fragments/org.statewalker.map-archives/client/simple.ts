// A map in a page without WebGL: Leaflet moves it, and protomaps-leaflet draws the same vector tiles on
// plain canvases, in the same colors. Letters are the browser's own. Maps of other fragments begin with
// it too (`./simple`): each gives its sources of tiles and the rules that draw them over the base map.

import Point from "@mapbox/point-geometry";
import { namedFlavor } from "@protomaps/basemaps";
import type { ClientContext } from "@statewalker/core.sdk/client";
import { FRAGMENT, fragmentAddresses } from "@statewalker/core.shell.browser";
import * as L from "leaflet";
import {
  type Feature,
  GeomType,
  isInRing,
  Labelers,
  type LabelRule,
  labelRules,
  type PaintRule,
  type PickedFeature,
  PmtilesSource,
  PolygonSymbolizer,
  type PreparedTile,
  paint,
  paintRules,
  pointMinDistToLines,
  pointMinDistToPoints,
  TileCache,
  type TileSource,
  View,
  type Zxy,
} from "protomaps-leaflet";
import { type Drawn, type Flavor, heightsOf, ID, type Relief } from "../src/api.js";
import outline from "./generated/land.js";
import { isDark, outlineColors } from "./look.js";
import { shadeOf } from "./shade.js";

/** Leaflet counts its zoom levels in tiles of 256 pixels, map files and MapLibre in tiles of 512. */
export const ZOOM = 1;

/** What Leaflet's own style sheet would say of the parts that are used here. */
const STYLES = `
.leaflet-container { overflow: hidden; outline-offset: -2px; -webkit-tap-highlight-color: transparent; }
.leaflet-pane, .leaflet-tile, .leaflet-marker-icon, .leaflet-tile-container, .leaflet-pane > svg,
.leaflet-pane > canvas, .leaflet-zoom-box { position: absolute; left: 0; top: 0; }
.leaflet-pane { z-index: 400; }
.leaflet-tile-pane { z-index: 200; }
.leaflet-marker-pane { z-index: 600; }
.leaflet-map-pane svg, .leaflet-map-pane canvas { z-index: auto; max-width: none; max-height: none; }
.leaflet-tile, .leaflet-marker-icon { user-select: none; -webkit-user-drag: none; }
.leaflet-tile { visibility: hidden; }
.leaflet-tile-loaded { visibility: inherit; }
.leaflet-tile-container { pointer-events: none; }
.leaflet-zoom-box { width: 0; height: 0; box-sizing: border-box; z-index: 800; border: 2px dotted #38f; background: rgb(255 255 255 / 0.5); }
.leaflet-zoom-animated { transform-origin: 0 0; }
svg.leaflet-zoom-animated { will-change: transform; }
.leaflet-zoom-anim .leaflet-zoom-animated { transition: transform 0.25s cubic-bezier(0, 0, 0.25, 1); }
.leaflet-zoom-anim .leaflet-tile, .leaflet-pan-anim .leaflet-tile { transition: none; }
.leaflet-zoom-anim .leaflet-zoom-hide { visibility: hidden; }
.leaflet-pane > svg path { pointer-events: none; }
.leaflet-container.leaflet-touch-drag { touch-action: pinch-zoom; }
.leaflet-container.leaflet-touch-drag.leaflet-touch-zoom { touch-action: none; }
.leaflet-crosshair, .leaflet-crosshair .leaflet-interactive { cursor: crosshair; }
`;
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLES);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

/** All that a map is drawn of: where its tiles come from, and what draws them, the lowest first. Of two
 * names in one place the one of the earlier rule is written. */
export interface Drawing {
  background: string;
  sources: ReadonlyMap<string, View>;
  paint: PaintRule[];
  labels: LabelRule[];
}

type Features = Map<string, Feature[]>;
type Get = (tile: Zxy, size: number) => Promise<Features>;

function viewOf(get: Get, deepest: number, levels = 1): View {
  const source: TileSource = { get };
  return new View(new TileCache(source, 256 << levels), deepest, levels);
}

/** The part of a tile's features that is in one of the four below it, as large as they are there. */
function partOf(features: Features, { x, y }: Zxy, size: number): Features {
  const by = new Point((x % 2) * size, (y % 2) * size);
  const part = new Map<string, Feature[]>();
  // what stands a little over the edge is drawn too
  const edge = size / 16;
  for (const [name, all] of features) {
    const its = all.flatMap((feature): Feature[] => {
      const { minX, minY, maxX, maxY } = feature.bbox;
      const bbox = {
        ...{ minX: minX * 2 - by.x, minY: minY * 2 - by.y },
        ...{ maxX: maxX * 2 - by.x, maxY: maxY * 2 - by.y },
      };
      const [low, high] = [-edge, size + edge];
      if (bbox.maxX < low || bbox.minX > high || bbox.maxY < low || bbox.minY > high) return [];
      const geom = feature.geom.map((line) => line.map((p) => p.mult(2).sub(by)));
      return [{ ...feature, bbox, geom }];
    });
    if (its.length) part.set(name, its);
  }
  return part;
}

/** Tiles of shapes at `address`, a `fragment://` one with `{z}/{x}/{y}` in it. Of a `sparse` source
 * the tiles farther out are shown larger where it has none (404); one with nothing in it (204) is
 * empty. */
export function shapesAt(
  context: Pick<ClientContext, "request">,
  address: string,
  { deepest, from = 0, sparse }: { deepest: number; from?: number; sparse?: boolean },
): View {
  const load = bytesAt(context, address);
  const view = viewOf(async (tile, size) => {
    if (tile.z < from) return new Map();
    const data = await load(tile).catch((e: { status?: number }) => {
      if (sparse && e.status === 404) return undefined;
      throw e;
    });
    if (!data) {
      if (!tile.z) return new Map();
      const up = { z: tile.z - 1, x: tile.x >> 1, y: tile.y >> 1 };
      return partOf(await view.tileCache.get(up), tile, size);
    }
    if (!data.byteLength) return new Map();
    // it reads a tile out of an archive: this one holds no more than it
    const archive = { getZxy: async () => ({ data }) } as unknown as PmtilesSource["p"];
    return new PmtilesSource(archive, false).get(tile, size);
  }, deepest);
  return view;
}

/** The layer of a source of pictures, whose one feature says `image`. */
export const PICTURE = "picture";
/** Tiles of pictures at `address`, 256 pixels wide. */
export function picturesAt(
  context: Pick<ClientContext, "request">,
  address: string,
  { deepest, from = 0 }: { deepest: number; from?: number },
): View {
  const load = bytesAt(context, address);
  return viewOf(
    async (tile, size) => {
      const data = tile.z < from ? new ArrayBuffer(0) : await load(tile);
      if (!data.byteLength) return new Map();
      return pictured(await createImageBitmap(new Blob([data])), size);
    },
    deepest,
    0,
  );
}
/** A tile that is a picture. */
function pictured(image: ImageBitmap, size: number): Features {
  const corners = [new Point(0, 0), new Point(size, size)];
  const feature = {
    ...{ geom: [corners], geomType: GeomType.Polygon, numVertices: 2 },
    ...{ bbox: { minX: 0, minY: 0, maxX: size, maxY: size }, props: { image } },
  } as unknown as Feature;
  return new Map([[PICTURE, [feature]]]);
}
/** The shadows of the ground; where its heights are known from farther out only, those, larger. */
function shadesAt(context: Pick<ClientContext, "request">, { rev, deepest }: Relief): View {
  const load = bytesAt(context, `${FRAGMENT}://${ID}/${heightsOf(rev)}`);
  const view = viewOf(async (tile, size) => {
    const data = await load(tile).catch((e: { status?: number }) => {
      if (e.status === 404) return undefined;
      throw e;
    });
    if (!data) {
      if (!tile.z) return new Map();
      const up = { z: tile.z - 1, x: tile.x >> 1, y: tile.y >> 1 };
      return partOf(await view.tileCache.get(up), tile, size);
    }
    // its colors are numbers: nothing may be put right in them
    const heights = await createImageBitmap(new Blob([data]), {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    const side = heights.width;
    const canvas = document.createElement("canvas");
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return new Map();
    ctx.drawImage(heights, 0, 0);
    heights.close();
    const shade = shadeOf(ctx.getImageData(0, 0, side, side).data, side, tile);
    return pictured(await createImageBitmap(new ImageData(shade, side)), size);
  }, deepest);
  return view;
}
/** Draws what `picturesAt` gives. */
export const pictures = (dataSource: string, opacity: number): PaintRule => ({
  dataSource,
  dataLayer: PICTURE,
  symbolizer: {
    draw(ctx, geom, _z, { props }) {
      const [a, b] = geom[0] ?? [];
      if (!a || !b) return;
      ctx.globalAlpha = opacity;
      ctx.drawImage(
        props.image as unknown as ImageBitmap,
        ...([a.x, a.y, b.x - a.x, b.y - a.y] as const),
      );
    },
  },
});

function bytesAt(context: Pick<ClientContext, "request">, address: string) {
  const load = fragmentAddresses(context);
  return async ({ z, x, y }: Zxy): Promise<ArrayBuffer> => {
    const at: Record<string, number> = { z, x, y };
    const url = address.replace(/\{([zxy])\}/g, (_, key) => String(at[key]));
    return (await load({ url, type: "arrayBuffer" })).data;
  };
}

/** A source as it is, but for these tiles: they are asked for anew. */
export function without(view: View, wrong: readonly Zxy[]): View {
  const { tileCache: was, maxDataLevel, levelDiff } = view;
  const cache = new TileCache(was.source, was.tileSize);
  const keys = new Set(wrong.map(({ z, x, y }) => `${x}:${y}:${z}`));
  for (const [key, entry] of was.cache) if (!keys.has(key)) cache.cache.set(key, entry);
  return new View(cache, maxDataLevel, levelDiff);
}

/** A place in the square of the world, `size` wide. */
function inWorld([lng, lat]: readonly [number, number], size: number): Point {
  const north = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
  return new Point((lng / 360 + 0.5) * size, (0.5 - north) * size);
}

/** What the tile on the map has at a place, or no farther from it than `near` pixels. `zoom` is a
 * whole level as Leaflet counts it. Whichever way the rings of an area turn, an odd number of them
 * around the place has it inside. */
export function shapesNear(
  view: View,
  place: readonly [number, number],
  zoom: number,
  near: number,
): PickedFeature[] {
  const on = inWorld(place, 256 * 2 ** zoom);
  const { dataTile, origin, scale } = view.dataTileForDisplayTile({
    ...{ z: zoom, x: Math.floor(on.x / 256), y: Math.floor(on.y / 256) },
  });
  const at = on.sub(origin).div(scale);
  const far = near / scale;
  const has = ({ geom, geomType }: Feature) =>
    geomType === GeomType.Point
      ? pointMinDistToPoints(at, geom) < far
      : geomType === GeomType.Line
        ? pointMinDistToLines(at, geom) < far
        : geom.filter((ring) => isInRing(at, ring)).length % 2 === 1;
  const tile = view.tileCache.cache.get(`${dataTile.x}:${dataTile.y}:${dataTile.z}`);
  return [...(tile?.data ?? [])].flatMap(([layerName, features]) =>
    features.filter(has).map((feature) => ({ feature, layerName })),
  );
}

/** The outline of the land as the one tile of the whole world. */
const land = viewOf(async (_, size) => {
  const at = ([lng = 0, lat = 0]: number[]) => inWorld([lng, lat], size);
  const features = (JSON.parse(outline) as number[][][][]).map((rings) => {
    const geom = rings.map((ring) => ring.map(at));
    const points = geom.flat();
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const bbox = {
      ...{ minX: Math.min(...xs), minY: Math.min(...ys) },
      ...{ maxX: Math.max(...xs), maxY: Math.max(...ys) },
    };
    const numVertices = points.length;
    return { geom, bbox, geomType: GeomType.Polygon, numVertices, props: {} } as Feature;
  });
  return new Map([["land", features]]);
}, 0);

/** What was made last for a page, as long as it has the same `rev`: another look draws the same
 * tiles. */
type Kept = WeakMap<object, { rev: string; view: View }>;
const bases: Kept = new WeakMap();
const shades: Kept = new WeakMap();
function kept(all: Kept, context: object, rev: string, make: () => View): View {
  let its = all.get(context);
  if (its?.rev !== rev) {
    its = { rev, view: make() };
    all.set(context, its);
  }
  return its.view;
}

/** The base maps over the outline of the land, as `baseStyle` of ./map has them; `shaded`: with light
 * and shadow of the ground. */
export function simpleBase(
  context: Pick<ClientContext, "request">,
  { rev, deepest, regions, relief }: Drawn,
  flavor: Flavor,
  language: string,
  shaded = false,
): Drawing {
  const colors = outlineColors(flavor);
  const sources = new Map([["land", land]]);
  const ground: PaintRule = {
    dataSource: "land",
    dataLayer: "land",
    symbolizer: new PolygonSymbolizer({ fill: colors.land }),
  };
  const shade: PaintRule[] = [];
  if (shaded && relief) {
    sources.set(
      "relief",
      kept(shades, context, relief.rev, () => shadesAt(context, relief)),
    );
    shade.push(pictures("relief", isDark(flavor) ? 0.8 : 1));
  }
  if (!regions) return { background: colors.sea, sources, paint: [ground, ...shade], labels: [] };
  const address = `${FRAGMENT}://${ID}/tiles/${rev}/{z}/{x}/{y}`;
  sources.set(
    "base",
    kept(bases, context, rev, () => shapesAt(context, address, { deepest, sparse: true })),
  );
  const colored = namedFlavor(flavor);
  const ofBase = <T extends PaintRule | LabelRule>(rule: T): T => ({ ...rule, dataSource: "base" });
  const rules = paintRules(colored).map(ofBase);
  // on the land, and under water and roads
  const water = rules.findIndex(({ dataLayer }) => dataLayer === "water");
  rules.splice(water < 0 ? rules.length : water, 0, ...shade);
  return {
    background: colored.background,
    sources,
    paint: [ground, ...rules],
    labels: labelRules(colored, language).map(ofBase),
  };
}

/** So many tiles keep their names in place: more than a large screen shows. */
const NAMED_TILES = 64;

/** The tiles of a map, each a canvas with all of the map's sources on it. */
export class SimpleTiles extends L.GridLayer {
  #drawing: Drawing;
  #scratch: CanvasRenderingContext2D;
  #labelers: Labelers;
  #shown = new Map<HTMLCanvasElement, L.Coords>();
  /** The last drawing of each: one that began before it is given up. */
  #last = new WeakMap<HTMLCanvasElement, Promise<void>>();
  #working = new Set<Promise<void>>();

  constructor(drawing: Drawing) {
    // one world, as MapLibre shows it here
    super({ noWrap: true, bounds: WORLD, keepBuffer: 1, updateWhenZooming: false });
    this.#drawing = drawing;
    this.#scratch = contextOf(document.createElement("canvas"));
    this.#labelers = this.#newLabelers();
    this.on("tileunload", ({ tile }) => {
      const canvas = tile as HTMLElement as HTMLCanvasElement;
      this.#shown.delete(canvas);
      // a phone has little room for canvases
      canvas.width = 0;
      canvas.height = 0;
    });
  }
  #newLabelers() {
    return new Labelers(this.#scratch, this.#drawing.labels, NAMED_TILES, (tiles) => {
      // a name may reach into the tiles around it
      for (const [canvas, { x, y, z }] of this.#shown)
        if (tiles.has(`${x}:${y}:${z}`)) void this.#draw(canvas);
    });
  }

  get drawing(): Drawing {
    return this.#drawing;
  }
  /** Draws something else in the place of what is there, which stays until it is ready. */
  show(drawing: Drawing) {
    this.#drawing = drawing;
    this.#labelers = this.#newLabelers();
    for (const canvas of this.#shown.keys()) void this.#draw(canvas);
  }

  override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const canvas = document.createElement("canvas");
    this.#shown.set(canvas, coords);
    void this.#draw(canvas).then(() => done(undefined, canvas));
    return canvas;
  }

  #draw(canvas: HTMLCanvasElement): Promise<void> {
    const mine: Promise<void> = Promise.resolve()
      .then(() => this.#paint(canvas, () => this.#last.get(canvas) === mine))
      .catch((e) => console.warn("The map:", e))
      .then(() => {
        this.#working.delete(mine);
        // whoever waits for this tile waits for what is drawn in its place
        const last = this.#last.get(canvas);
        return last === mine ? undefined : last;
      });
    this.#last.set(canvas, mine);
    this.#working.add(mine);
    return mine;
  }

  async #paint(canvas: HTMLCanvasElement, wanted: () => boolean) {
    const coords = this.#shown.get(canvas);
    if (!coords) return;
    const { sources, background, paint: rules } = this.#drawing;
    const labelers = this.#labelers;
    const tiles = new Map<string, PreparedTile[]>();
    await Promise.all(
      [...sources].map(async ([name, view]) => {
        try {
          tiles.set(name, [await view.getDisplayTile(coords)]);
        } catch (e) {
          // the others are drawn all the same
          console.warn("The map:", (e as Error)?.message ?? e);
        }
      }),
    );
    if (!wanted() || !this.#shown.has(canvas)) return;
    const { x, y, z } = coords;
    labelers.add(z, tiles);
    // between two levels a tile is shown larger, and its letters stay sharp
    const larger = this._map ? this._map.getZoomScale(this._map.getZoom(), z) : 1;
    const sharp = (window.devicePixelRatio || 1) * Math.min(Math.SQRT2, Math.max(1, larger));
    canvas.width = Math.round(256 * sharp);
    canvas.height = Math.round(256 * sharp);
    const ctx = contextOf(canvas);
    ctx.scale(canvas.width / 256, canvas.height / 256);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 256, 256);
    // a line's half is as wide as this at most
    const edge = 16;
    const box = {
      ...{ minX: 256 * x - edge, minY: 256 * y - edge },
      ...{ maxX: 256 * (x + 1) + edge, maxY: 256 * (y + 1) + edge },
    };
    const names = labelers.getIndex(z) ?? null;
    paint(ctx, z, tiles, names, rules, box, new Point(256 * x, 256 * y), false);
  }

  /** Once all that is seen is drawn, or after so many ms. */
  async settled(patience: number): Promise<void> {
    const late = Date.now() + patience;
    while (this.#working.size && Date.now() < late)
      await Promise.race([
        Promise.all(this.#working),
        new Promise((done) => setTimeout(done, late - Date.now())),
      ]);
  }

  /** What is seen of the map as a picture, without what stands on it. */
  picture(type = "image/webp", quality = 0.9): string {
    const container = this._map.getContainer();
    const { left, top, width, height } = container.getBoundingClientRect();
    const sharp = window.devicePixelRatio || 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * sharp);
    canvas.height = Math.round(height * sharp);
    const ctx = contextOf(canvas);
    ctx.scale(sharp, sharp);
    ctx.fillStyle = this.#drawing.background;
    ctx.fillRect(0, 0, width, height);
    for (const tile of this.#shown.keys()) {
      if (!tile.width) continue;
      const at = tile.getBoundingClientRect();
      ctx.drawImage(tile, at.left - left, at.top - top, at.width, at.height);
    }
    return canvas.toDataURL(type, quality);
  }
}
function contextOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser draws on no canvas.");
  return ctx;
}

const WORLD: L.LatLngBoundsExpression = [
  [-85.0511, -180],
  [85.0511, 180],
];

export interface SimpleMap {
  map: L.Map;
  tiles: SimpleTiles;
  /** Shows a place: `zoom` as map files count it. */
  look(center: readonly [number, number], zoom: number, soon?: boolean): void;
  background(color: string): void;
  dispose(): void;
}

/** A map in an element of its own in `container`. */
export function simpleMapIn(
  container: HTMLElement,
  drawing: Drawing,
  {
    center: [lng, lat],
    zoom,
    maxZoom = 20,
    still,
  }: { center: readonly [number, number]; zoom: number; maxZoom?: number; still?: boolean },
): SimpleMap {
  style();
  const element = document.createElement("div");
  element.setAttribute("role", "region");
  element.style.cssText = `position:absolute;inset:0;z-index:0;background:${drawing.background}`;
  container.append(element);
  const moves = !still && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const map = L.map(element, {
    attributionControl: false,
    zoomControl: false,
    maxZoom: maxZoom + ZOOM,
    minZoom: 0,
    maxBounds: WORLD,
    maxBoundsViscosity: 1,
    fadeAnimation: false,
    zoomAnimation: moves,
    inertia: moves,
    ...(still && {
      ...{ dragging: false, keyboard: false, scrollWheelZoom: false, touchZoom: false },
      ...{ doubleClickZoom: false, boxZoom: false },
    }),
    // a hand stops where the letters are sharp; a file may say any zoom
    zoomSnap: 0,
  });
  const look = ([lng, lat]: readonly [number, number], zoom: number, soon = true) => {
    map.options.zoomSnap = 0;
    map.setView([lat, L.Util.wrapNum(lng, [-180, 180], true)], zoom + ZOOM, {
      animate: !soon && moves,
    });
    map.options.zoomSnap = 1;
  };
  look([lng, lat], zoom);
  if (!still) element.style.cursor = "grab";
  const tiles = new SimpleTiles(drawing).addTo(map);
  return {
    map,
    tiles,
    look,
    background(color) {
      element.style.background = color;
    },
    dispose() {
      map.remove();
      element.remove();
    },
  };
}
