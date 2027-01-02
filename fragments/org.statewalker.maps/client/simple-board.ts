// A map file drawn without WebGL: the same base map, layers and places as in ./board, by Leaflet and
// protomaps-leaflet.

import type { GeoBox } from "@statewalker/fragment.geo-layers/api";
import type { Drawn } from "@statewalker/fragment.map-archives/api";
import { languageOf, onLook } from "@statewalker/fragment.map-archives/look";
import {
  type SimpleMap,
  simpleBase,
  simpleMapIn,
  ZOOM,
} from "@statewalker/fragment.map-archives/simple";
import * as L from "leaflet";
import type { MapContent, Place } from "../src/api.js";
import {
  type Board,
  type BoardOptions,
  boxOf,
  type Camera,
  FIT,
  flavorIn,
  rounded,
} from "./boards.js";
import type { Shape, ToDraw } from "./layers.js";
import { Places, type Stand } from "./places.js";
import { drawingWith, Sources, shapeAt } from "./simple-layers.js";

const placeOf = ({ lng, lat }: L.LatLng): [number, number] => [
  rounded(L.Util.wrapNum(lng, [-180, 180], true)),
  rounded(lat),
];

export class SimpleBoard implements Board {
  #its: SimpleMap;
  #sources: Sources;
  #seen: ReturnType<Sources["of"]> = [];
  #places: Places;
  #content: MapContent;
  #drawn: Drawn;
  #layers: readonly ToDraw[];
  #chosen: Shape | undefined;
  /** What is drawn, as a text that tells another drawing from it. */
  #key = "";
  #unlook: () => void;

  constructor(private readonly o: BoardOptions) {
    this.#sources = new Sources(o.context);
    this.#content = o.map;
    this.#drawn = o.drawn;
    this.#layers = o.layers;
    const { center, zoom } = o.camera ?? o.map;
    this.#its = simpleMapIn(o.container, this.#drawing(), { center, zoom, still: o.still });
    this.#key = this.#keyNow();
    const { map } = this.#its;
    map.on("move zoom", () => o.looked?.());
    map.on("click", ({ latlng, originalEvent }) => {
      if ((originalEvent.target as Element).closest("[data-map-place]")) return;
      const at = placeOf(latlng);
      o.pressed?.(at, shapeAt(this.#seen, at, map.getZoom()));
    });
    this.#unlook = onLook(() => this.#draw());
    this.#places = new Places(o, (...its) => this.#put(...its));
    this.#places.show(o.map.places, false);
  }

  #drawing() {
    const { look, layers, relief } = this.#content;
    // it has no ground in 3D: that is shaded here
    const base = simpleBase(
      ...([this.o.context, this.#drawn, flavorIn(look), languageOf()] as const),
      relief !== "off",
    );
    this.#seen = this.#sources.of(this.#layers);
    return drawingWith(base, layers, this.#seen, this.#chosen);
  }
  #keyNow() {
    const { look, relief } = this.#content;
    const its = this.#layers.map(({ layer, model, values }) => [layer, model, values]);
    return JSON.stringify([
      its,
      this.#chosen,
      this.#drawn,
      flavorIn(look),
      languageOf(),
      relief !== "off",
    ]);
  }
  #draw() {
    const key = this.#keyNow();
    if (key === this.#key) return;
    this.#key = key;
    const drawing = this.#drawing();
    this.#its.background(drawing.background);
    this.#its.tiles.show(drawing);
  }

  get camera(): Camera {
    const { map } = this.#its;
    return {
      center: placeOf(map.getCenter()),
      zoom: Math.max(0, Math.round((map.getZoom() - ZOOM) * 100) / 100),
    };
  }

  show(map: MapContent, drawn: Drawn, layers: readonly ToDraw[], movable: boolean) {
    this.#content = map;
    this.#drawn = drawn;
    this.#layers = layers;
    this.#draw();
    this.#places.show(map.places, movable);
  }
  choose(shape: Shape | undefined) {
    this.#chosen = shape;
    this.#draw();
  }

  #put(
    element: HTMLElement,
    at: [number, number],
    dragged: (to?: [number, number]) => void,
  ): Stand {
    const marker = L.marker(pointOf(at), {
      icon: L.divIcon({ html: element, className: "", iconSize: [0, 0] }),
      keyboard: false,
      draggable: true,
      autoPan: true,
    }).addTo(this.#its.map);
    // its bottom's middle is on the place
    element.style.transform = "translate(-50%, -100%)";
    marker.on("dragstart", () => dragged());
    marker.on("dragend", () => dragged(placeOf(marker.getLatLng())));
    return {
      at: (at) => void marker.setLatLng(pointOf(at)),
      movable: (movable) => void marker.dragging?.[movable ? "enable" : "disable"](),
      remove: () => void marker.remove(),
    };
  }
  select(id: string | undefined) {
    this.#places.select(id);
  }
  focus(id?: string) {
    if (id === undefined) this.#its.map.getContainer().focus({ preventScroll: true });
    else this.#places.focus(id);
  }
  name(label: string) {
    this.#its.map.getContainer().setAttribute("aria-label", label);
  }
  hand(placing: boolean) {
    this.#its.map.getContainer().style.cursor = placing ? "crosshair" : "grab";
  }

  at(at: [number, number]) {
    const { x, y } = this.#its.map.latLngToContainerPoint(pointOf(at));
    return { x, y };
  }
  look({ center, zoom }: Camera, soon = true) {
    this.#its.look(center, zoom, soon);
  }
  zoom(by: number) {
    const { map } = this.#its;
    map.setZoom(Math.round(map.getZoom()) + by);
  }
  all(boxes: readonly GeoBox[] = [], places: readonly Place[] = this.#content.places) {
    const box = boxOf(boxes, places);
    if (!box) return this.look(this.#content, false);
    const [w, s, e, n] = box;
    this.#its.map.fitBounds(L.latLngBounds([s, w], [n, e]), {
      padding: [FIT.padding, FIT.padding],
      maxZoom: FIT.maxZoom + ZOOM,
    });
  }

  async picture(patience: number) {
    await this.#its.tiles.settled(patience);
    return this.#its.tiles.picture();
  }

  resize() {
    this.#its.map.invalidateSize({ animate: false });
  }
  dispose() {
    this.#unlook();
    this.#places.dispose();
    this.#its.dispose();
  }
}

const pointOf = ([lng, lat]: readonly [number, number]): L.LatLngTuple => [
  lat,
  L.Util.wrapNum(lng, [-180, 180], true),
];
