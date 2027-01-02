// A map file drawn in an element: the base map, its layers (./layers.ts), and its places as buttons that stand on it, so that
// the keys and a screen reader reach them as any others.

import type { ClientContext } from "@statewalker/core.sdk/client";
import type { GeoBox } from "@statewalker/fragment.geo-layers/api";
import type { Drawn, Flavor } from "@statewalker/fragment.map-archives/api";
import {
  baseStyle,
  flavorOf,
  languageOf,
  mapIn,
  onLook,
} from "@statewalker/fragment.map-archives/map";
import {
  type LngLatLike,
  type Map as MapLibre,
  Marker,
  type StyleSpecification,
  type VectorTileSource,
} from "maplibre-gl";
import type { MapContent, Place } from "../src/api.js";
import { type Shape, shapeOf, sourceOf, type ToDraw, withLayers, wrongSince } from "./layers.js";

export interface Camera {
  center: [number, number];
  zoom: number;
}
/** With more places than these, a name is shown where somebody points at it only. */
const NAMED = 40;
const PIN = "#d4543b";

const flavorIn = (look: MapContent["look"]): Flavor => (look === "auto" ? flavorOf() : look);

/** The sign of a place, its tip at the element's bottom in the middle. */
export function pin(color = PIN): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 30");
  svg.setAttribute("class", "block h-[30px] w-6 drop-shadow");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "M12 29C7 21 2.5 16.500 2.500 11a9.500 9.500 0 0 1 19 0C21.500 16.500 17 21 12 29Z",
  );
  path.setAttribute("stroke", "#fff");
  path.setAttribute("stroke-width", "1.5");
  // set as a style: a color of a file is nothing but a color there
  path.style.fill = CSS.supports("color", color) ? color : PIN;
  const dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  for (const [key, value] of Object.entries({ cx: 12, cy: 11, r: 3.5, fill: "#fff" }))
    dot.setAttribute(key, String(value));
  svg.append(path, dot);
  return svg;
}

export interface BoardOptions {
  context: Pick<ClientContext, "request">;
  container: HTMLElement;
  drawn: Drawn;
  map: MapContent;
  layers: readonly ToDraw[];
  camera?: Camera;
  /** A picture is made of it: nothing in it is to be taken hold of. */
  still?: boolean;
  /** What a place without a name is called. */
  unnamed: string;
  /** It looks elsewhere now. */
  looked?(): void;
  select?(id: string | undefined): void;
  moved?(id: string, at: [number, number]): void;
  /** Somebody pressed on the map itself, at a place, and maybe on a shape of a layer there. */
  pressed?(at: [number, number], shape?: Shape): void;
}

interface Shown {
  marker: Marker;
  place: string;
}

export class Board {
  readonly map: MapLibre;
  #markers = new Map<string, Shown>();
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
  #over = false;
  #unlook: () => void;
  #movable = false;
  #selected: string | undefined;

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
    const { center, zoom } = o.camera ?? o.map;
    this.map = mapIn(o.context, o.container, this.#whole(), {
      center: center as LngLatLike,
      zoom,
      maxZoom: 20,
      interactive: !o.still,
      ...(o.still && { canvasContextAttributes: { preserveDrawingBuffer: true } }),
    });
    this.map.on("move", () => o.looked?.());
    this.map.on("click", (e) => {
      if ((e.originalEvent.target as Element).closest("[data-map-place]")) return;
      const at = e.lngLat.wrap();
      o.pressed?.([rounded(at.lng), rounded(at.lat)], this.#shapeAt(e.point));
    });
    this.#see();
    this.#unlook = onLook(() => this.#restyle());
    this.#places();
  }

  static async in(o: BoardOptions): Promise<Board> {
    const key = keyOf(o.drawn, o.map.look);
    const style = await baseStyle(o.context, o.drawn, flavorIn(o.map.look), languageOf());
    return new Board(o, style, key);
  }

  get camera(): Camera {
    const { lng, lat } = this.map.getCenter().wrap();
    return {
      center: [rounded(lng), rounded(lat)],
      zoom: Math.round(this.map.getZoom() * 100) / 100,
    };
  }

  show(map: MapContent, drawn: Drawn, layers: readonly ToDraw[], movable: boolean) {
    this.#content = map;
    this.#drawn = drawn;
    this.#movable = movable;
    this.#layers = layers;
    if (keyOf(drawn, map.look) !== this.#style) this.#restyle();
    this.#draw();
    this.#places();
  }

  #restyle() {
    const key = keyOf(this.#drawn, this.#content.look);
    this.#style = key;
    const turn = ++this.#styled;
    void baseStyle(this.o.context, this.#drawn, flavorIn(this.#content.look), languageOf()).then(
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
    const its = this.#layers.map(({ layer, model, values }) => [layer, model?.tiles, values]);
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
      this.map.setStyle(this.#whole());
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
    const its = this.map.getSource<VectorTileSource>(source);
    // the style is being read: it is made once it is there
    if (!its) {
      this.map.once("styledata", () => !this.#over && this.#refresh(source, wrong));
      return;
    }
    if (wrong === "all") its.setTiles(its.tiles);
    else
      this.map.refreshTiles(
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
    const layers = this.map
      .getStyle()
      .layers.filter(({ id }) => id.startsWith("layer:"))
      .map(({ id }) => id);
    if (!layers.length) return undefined;
    const found = [
      ...this.map.queryRenderedFeatures([x, y], { layers }),
      // a line is thin, and a point small
      ...this.map.queryRenderedFeatures(
        [
          [x - near, y - near],
          [x + near, y + near],
        ],
        { layers },
      ),
    ];
    return found[0] && shapeOf(found[0]);
  }
  /** Marks a shape of a layer. */
  choose(shape: Shape | undefined) {
    if (JSON.stringify(shape) === JSON.stringify(this.#chosen)) return;
    this.#chosen = shape;
    this.#draw();
  }

  #places() {
    const { places } = this.#content;
    const ids = new Set(places.map((p) => p.id));
    for (const [id, { marker }] of this.#markers)
      if (!ids.has(id)) {
        marker.remove();
        this.#markers.delete(id);
      }
    const named = places.length <= NAMED;
    for (const place of places) {
      const selected = place.id === this.#selected;
      const key = JSON.stringify([place, named, selected, this.#movable]);
      const shown = this.#markers.get(place.id);
      if (shown?.place === key) continue;
      const marker = shown?.marker ?? this.#marker(place.id);
      this.#fill(marker.getElement(), place, named, selected);
      marker.setDraggable(this.#movable && !this.o.still).setLngLat(place.at);
      if (!shown) marker.addTo(this.map);
      this.#markers.set(place.id, { marker, place: key });
    }
  }

  #marker(id: string): Marker {
    const element = document.createElement(this.o.still ? "span" : "button");
    element.dataset.mapPlace = id;
    element.className =
      "group absolute top-0 left-0 rounded-sm outline-none hover:z-10 focus-visible:z-10";
    const marker = new Marker({ element, anchor: "bottom" });
    if (!this.o.still) {
      (element as HTMLButtonElement).type = "button";
      let dragged = false;
      marker.on("dragstart", () => {
        dragged = true;
      });
      marker.on("dragend", () => {
        const { lng, lat } = marker.getLngLat().wrap();
        this.o.moved?.(id, [rounded(lng), rounded(lat)]);
        // the keys are for it, such as those of Undo
        element.focus({ preventScroll: true });
        // the click that ends a drag comes after it
        setTimeout(() => {
          dragged = false;
        });
      });
      element.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!dragged) this.o.select?.(id);
      });
    }
    return marker;
  }

  #fill(element: HTMLElement, place: Place, named: boolean, selected: boolean) {
    const name = place.name ?? "";
    element.setAttribute("aria-label", name || this.o.unnamed);
    if (!this.o.still) element.setAttribute("aria-pressed", String(selected));
    const label = document.createElement("span");
    label.textContent = name;
    // on white in every look: it stands on a map, whatever the page's colours
    label.className = [
      "pointer-events-none absolute top-full left-1/2 w-max max-w-40 -translate-x-1/2 truncate rounded-sm bg-white/90 px-1 text-black text-xs",
      named || selected ? "" : "hidden group-hover:block group-focus-visible:block",
    ].join(" ");
    const sign = pin(place.color);
    if (selected) sign.classList.add("scale-125", "origin-bottom");
    sign.classList.add(
      "group-focus-visible:outline-2",
      "group-focus-visible:outline-offset-2",
      "group-focus-visible:outline-ring",
      "rounded-sm",
    );
    element.replaceChildren(sign, ...(name ? [label] : []));
  }

  select(id: string | undefined) {
    this.#selected = id;
    this.#places();
  }
  focus(id: string) {
    this.#markers.get(id)?.marker.getElement().focus({ preventScroll: true });
  }

  /** Where a place is in the element, in pixels. */
  at(at: [number, number]): { x: number; y: number } {
    return this.map.project(at);
  }

  look({ center, zoom }: Camera, soon = true) {
    if (soon) this.map.jumpTo({ center, zoom });
    else this.map.easeTo({ center, zoom, duration: 400 });
  }
  zoom(by: number) {
    this.map.zoomTo(Math.round(this.map.getZoom()) + by, { duration: 200 });
  }
  /** All places and what lies in `boxes`, or the map as it opens when there is nothing. */
  all(boxes: readonly GeoBox[] = [], places = this.#content.places) {
    const all = [...boxes, ...places.map(({ at: [x, y] }): GeoBox => [x, y, x, y])];
    if (!all.length) return this.look(this.#content, false);
    const edge = (i: number) => all.map((box) => box[i] as number);
    this.map.fitBounds(
      [
        ...[Math.min(...edge(0)), Math.min(...edge(1))],
        ...[Math.max(...edge(2)), Math.max(...edge(3))],
      ] as GeoBox,
      { padding: 70, maxZoom: 15, duration: 400 },
    );
  }

  resize() {
    this.map.resize();
  }
  dispose() {
    this.#over = true;
    this.#unlook();
    for (const { marker } of this.#markers.values()) marker.remove();
    this.map.remove();
  }
}

const keyOf = (drawn: Drawn, look: MapContent["look"]) => `${drawn.rev}/${look}`;
/** To a tenth of a meter. */
const rounded = (v: number) => Math.round(v * 1e6) / 1e6;
