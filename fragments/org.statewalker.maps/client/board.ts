// A map file drawn with MapLibre: the base map, its layers (./layers.ts) and its places.

import type { GeoBox } from "@statewalker/fragment.geo-layers/api";
import type { Drawn } from "@statewalker/fragment.map-archives/api";
import { languageOf, onLook } from "@statewalker/fragment.map-archives/look";
import { baseStyle, mapIn, turnable } from "@statewalker/fragment.map-archives/map";
import {
  type LngLatLike,
  type Map as MapLibre,
  Marker,
  type StyleSpecification,
  type VectorTileSource,
} from "maplibre-gl";
import { MAX_TILT, type MapContent, type Place, TILT } from "../src/api.js";
import {
  type Board,
  type BoardOptions,
  boxOf,
  type Camera,
  FIT,
  flavorIn,
  rounded,
} from "./boards.js";
import { type Shape, shapeOf, sourceOf, type ToDraw, withLayers, wrongSince } from "./layers.js";
import { Places, type Stand } from "./places.js";

export class GlBoard implements Board {
  readonly #map: MapLibre;
  #places: Places;
  #content: MapContent;
  #drawn: Drawn;
  #styled = 0;
  #style: string;
  /** The base map's style, without the layers. */
  #base: StyleSpecification;
  #layers: readonly ToDraw[];
  /** The style's layers as they are drawn, and the change of each that its tiles show. */
  #drawnAs: string;
  #seen = new Map<string, { tiles: string; rev: number }>();
  #chosen: Shape | undefined;
  /** In 3D: it may be turned and tilted. */
  #deep: boolean;
  #over = false;
  #unlook: () => void;

  private constructor(
    private readonly o: BoardOptions,
    base: StyleSpecification,
    key: string,
  ) {
    this.#base = base;
    this.#layers = o.layers;
    this.#drawnAs = this.#layersKey();
    this.#content = o.map;
    this.#drawn = o.drawn;
    this.#style = key;
    const camera = o.camera ?? o.map;
    const { center, zoom } = camera;
    this.#deep = isDeep(o.map, o.drawn);
    this.#map = mapIn(o.context, o.container, this.#whole(), {
      center: center as LngLatLike,
      zoom,
      maxZoom: 20,
      maxPitch: MAX_TILT,
      ...(this.#deep && tiltOf(camera)),
      interactive: !o.still,
      ...(o.still && { canvasContextAttributes: { preserveDrawingBuffer: true } }),
    });
    if (!o.still) turnable(this.#map, this.#deep);
    this.#map.on("move", () => o.looked?.());
    this.#map.on("click", (e) => {
      if ((e.originalEvent.target as Element).closest("[data-map-place]")) return;
      const at = e.lngLat.wrap();
      o.pressed?.([rounded(at.lng), rounded(at.lat)], this.#shapeAt(e.point));
    });
    this.#see();
    this.#unlook = onLook(() => this.#restyle());
    this.#places = new Places(o, (...its) => this.#put(...its));
    this.#places.show(o.map.places, false);
  }

  static async in(o: BoardOptions): Promise<GlBoard> {
    return new GlBoard(o, await styleOf(o, o.drawn, o.map), keyOf(o.drawn, o.map));
  }

  get camera(): Camera {
    const { lng, lat } = this.#map.getCenter().wrap();
    return {
      center: [rounded(lng), rounded(lat)],
      zoom: Math.round(this.#map.getZoom() * 100) / 100,
      ...(this.#deep && {
        pitch: Math.round(this.#map.getPitch()),
        bearing: Math.round(this.#map.getBearing()),
      }),
    };
  }

  show(map: MapContent, drawn: Drawn, layers: readonly ToDraw[], movable: boolean) {
    this.#content = map;
    this.#drawn = drawn;
    this.#layers = layers;
    if (keyOf(drawn, map) !== this.#style) this.#restyle();
    const deep = isDeep(map, drawn);
    if (deep !== this.#deep) {
      this.#deep = deep;
      if (!this.o.still) turnable(this.#map, deep);
      // its hills are seen from aside only, and a flat map from above
      this.#map.easeTo({ ...(deep ? tiltOf(map) : { pitch: 0, bearing: 0 }), duration: 600 });
    }
    this.#draw();
    this.#places.show(map.places, movable);
  }

  #restyle() {
    const key = keyOf(this.#drawn, this.#content);
    this.#style = key;
    const turn = ++this.#styled;
    void styleOf(this.o, this.#drawn, this.#content).then(
      (base) => {
        if (this.#over || turn !== this.#styled) return;
        this.#base = base;
        this.#drawnAs = "";
        this.#draw();
      },
      (e) => console.warn("The map:", e),
    );
  }

  #whole() {
    return withLayers(this.#base, this.#content.layers, this.#layers, this.#chosen);
  }
  /** All that the style's layers are made of; a change of their shapes alone is not. */
  #layersKey() {
    const its = this.#layers.map(({ layer, model, values }) => [
      ...[layer, model?.tiles, values],
      ...(model?.made ? [model.made, model.deepest] : []),
    ]);
    return JSON.stringify([its, this.#chosen]);
  }
  /** What the tiles show now. */
  #see() {
    this.#seen = new Map(
      this.#layers.flatMap(({ layer, model }) =>
        model?.tiles && !layer.hidden
          ? [[layer.id, { tiles: `${model.tiles}/${layer.by}`, rev: model.rev }]]
          : [],
      ),
    );
  }
  #draw() {
    const key = this.#layersKey();
    if (key !== this.#drawnAs) {
      this.#drawnAs = key;
      this.#map.setStyle(this.#whole());
    }
    const seen = this.#seen;
    this.#see();
    for (const { layer, model } of this.#layers) {
      const was = seen.get(layer.id);
      // one that was not here begins with the tiles as they are
      if (!model || !was || was.tiles !== this.#seen.get(layer.id)?.tiles) continue;
      const wrong = wrongSince(was.rev, model);
      if (wrong.length) this.#refresh(sourceOf(layer.id), wrong);
    }
  }
  #refresh(source: string, wrong: "all" | string[]) {
    const its = this.#map.getSource<VectorTileSource>(source);
    // the style is being read: it is made once it is there
    if (!its) {
      this.#map.once("styledata", () => !this.#over && this.#refresh(source, wrong));
      return;
    }
    if (wrong === "all") its.setTiles(its.tiles);
    else
      this.#map.refreshTiles(
        source,
        wrong.map((name) => {
          const [z = 0, x = 0, y = 0] = name.split("/").map(Number);
          return { z, x, y };
        }),
      );
  }

  /** The shape of a layer at a point of the element, the highest first. */
  #shapeAt({ x, y }: { x: number; y: number }): Shape | undefined {
    const near = 4;
    const layers = this.#map
      .getStyle()
      .layers.filter(({ id }) => id.startsWith("layer:"))
      .map(({ id }) => id);
    if (!layers.length) return undefined;
    const found = [
      ...this.#map.queryRenderedFeatures([x, y], { layers }),
      // a line is thin, and a point small
      ...this.#map.queryRenderedFeatures(
        [
          [x - near, y - near],
          [x + near, y + near],
        ],
        { layers },
      ),
    ];
    return found[0] && shapeOf(found[0]);
  }
  choose(shape: Shape | undefined) {
    if (JSON.stringify(shape) === JSON.stringify(this.#chosen)) return;
    this.#chosen = shape;
    this.#draw();
  }

  #put(
    element: HTMLElement,
    at: [number, number],
    dragged: (to?: [number, number]) => void,
  ): Stand {
    const marker = new Marker({ element, anchor: "bottom" }).setLngLat(at).addTo(this.#map);
    marker.on("dragstart", () => dragged());
    marker.on("dragend", () => {
      const { lng, lat } = marker.getLngLat().wrap();
      dragged([rounded(lng), rounded(lat)]);
    });
    return {
      at: (at) => void marker.setLngLat(at),
      movable: (movable) => void marker.setDraggable(movable),
      remove: () => void marker.remove(),
    };
  }

  select(id: string | undefined) {
    this.#places.select(id);
  }
  focus(id?: string) {
    if (id === undefined) this.#map.getCanvas().focus({ preventScroll: true });
    else this.#places.focus(id);
  }
  name(label: string) {
    this.#map.getCanvas().setAttribute("aria-label", label);
  }
  hand(placing: boolean) {
    this.#map.getCanvasContainer().style.cursor = placing ? "crosshair" : "grab";
  }

  at(at: [number, number]): { x: number; y: number } {
    return this.#map.project(at);
  }

  look({ center, zoom, pitch, bearing }: Camera, soon = true) {
    const to = {
      ...{ center, zoom },
      ...(this.#deep && pitch !== undefined && { pitch }),
      ...(this.#deep && bearing !== undefined && { bearing }),
    };
    if (soon) this.#map.jumpTo(to);
    else this.#map.easeTo({ ...to, duration: 400 });
  }
  zoom(by: number) {
    this.#map.zoomTo(Math.round(this.#map.getZoom()) + by, { duration: 200 });
  }
  all(boxes: readonly GeoBox[] = [], places: readonly Place[] = this.#content.places) {
    const box = boxOf(boxes, places);
    if (!box) return this.look(this.#content, false);
    const { pitch, bearing } = this.camera;
    this.#map.fitBounds(box, { ...FIT, pitch, bearing, duration: 400 });
  }

  async picture(patience: number) {
    await Promise.race([
      new Promise((done) => this.#map.once("idle", done)),
      new Promise((done) => setTimeout(done, patience)),
    ]);
    return this.#map.getCanvas().toDataURL("image/webp", 0.9);
  }

  resize() {
    this.#map.resize();
  }
  dispose() {
    this.#over = true;
    this.#unlook();
    this.#places.dispose();
    this.#map.remove();
  }
}

const keyOf = (drawn: Drawn, { look, relief }: MapContent) =>
  [drawn.rev, look, ...(relief === "off" ? [] : [relief, drawn.relief?.rev])].join("/");
const styleOf = ({ context }: BoardOptions, drawn: Drawn, { look, relief }: MapContent) =>
  baseStyle(
    ...([context, drawn, flavorIn(look), languageOf()] as const),
    relief === "off" ? undefined : relief,
  );
const isDeep = ({ relief }: MapContent, drawn: Drawn) => relief === "ground" && !!drawn.relief;
const tiltOf = ({ pitch = TILT, bearing = 0 }: Omit<Camera, "center" | "zoom">) => ({
  pitch,
  bearing,
});
