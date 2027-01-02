// The map where a region is chosen: the land of the world in outline, what is here already over it, and
// the area that somebody draws.

import type { ClientContext } from "@statewalker/core.sdk/client";
import type { GeoJSONSource, Map as MapLibre, StyleSpecification } from "maplibre-gl";
import type { Box, Drawn, Flavor, Region } from "../src/api.js";
import outline from "./generated/land.js";
import { baseStyle, mapIn } from "./map.js";

const ringOf = ([w, s, e, n]: Box) => [
  [w, s],
  [e, s],
  [e, n],
  [w, n],
  [w, s],
];
type Features = Exclude<Parameters<GeoJSONSource["setData"]>[0], string>;
const areasOf = (boxes: readonly Box[]): Features => ({
  type: "FeatureCollection",
  features: boxes.map((box) => ({
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [ringOf(box)] },
  })),
});

const COLOURS = {
  light: { land: "#e2dfda", here: "#3b6fd4", chosen: "#d4543b" },
  dark: { land: "#42454d", here: "#7da2f0", chosen: "#f0907d" },
};

/** The base maps' style with the land under it, and the boxes above all. */
function withBoxes(style: StyleSpecification, flavor: Flavor): StyleSpecification {
  const { land, here, chosen } = COLOURS[flavor === "dark" ? "dark" : "light"];
  const [background, ...layers] = style.layers;
  const box = (source: string, colour: string, fill: number, width: number) =>
    [
      {
        id: `${source}-area`,
        type: "fill",
        source,
        paint: { "fill-color": colour, "fill-opacity": fill },
      },
      {
        id: `${source}-line`,
        type: "line",
        source,
        paint: { "line-color": colour, "line-width": width },
      },
    ] as StyleSpecification["layers"];
  return {
    ...style,
    sources: {
      ...style.sources,
      land: {
        type: "geojson",
        data: { type: "MultiPolygon", coordinates: JSON.parse(outline) },
      },
      here: { type: "geojson", data: areasOf([]) },
      chosen: { type: "geojson", data: areasOf([]) },
    },
    layers: [
      ...(background ? [background] : []),
      { id: "land", type: "fill", source: "land", paint: { "fill-color": land } },
      ...layers,
      ...box("here", here, 0.06, 1.5),
      ...box("chosen", chosen, 0.12, 2),
    ],
  };
}

export class Chooser {
  #map: MapLibre;
  #here: readonly Box[] = [];
  #chosen: Box | undefined;
  #over = false;
  /** Ends the drawing that waits for a hand. */
  #stop: (() => void) | undefined;

  private constructor(
    private readonly context: ClientContext,
    container: HTMLElement,
    style: StyleSpecification,
  ) {
    this.#map = mapIn(context, container, style, { center: [10, 30], zoom: 0.6, maxZoom: 16 });
    // once the style is another, the boxes are to be drawn again
    this.#map.on("styledata", () => this.#show());
  }

  static async in(
    context: ClientContext,
    container: HTMLElement,
    drawn: Drawn,
    flavor: Flavor,
    language: string,
  ): Promise<Chooser> {
    const style = withBoxes(await baseStyle(context, drawn, flavor, language), flavor);
    return new Chooser(context, container, style);
  }

  async restyle(drawn: Drawn, flavor: Flavor, language: string) {
    const style = withBoxes(await baseStyle(this.context, drawn, flavor, language), flavor);
    if (!this.#over) this.#map.setStyle(style);
  }

  #show() {
    for (const [name, boxes] of [
      ["here", this.#here],
      ["chosen", this.#chosen ? [this.#chosen] : []],
    ] as const)
      this.#map.getSource<GeoJSONSource>(name)?.setData(areasOf(boxes));
  }

  here(regions: readonly Region[]) {
    this.#here = regions.map((r) => r.box);
    this.#show();
  }

  choose(box: Box | undefined, go = false) {
    this.#chosen = box;
    this.#show();
    if (box && go) this.look(box);
  }

  look([w, s, e, n]: Box) {
    this.#map.fitBounds([w, s, e, n], { padding: 40, duration: 400 });
  }

  zoom(by: number) {
    this.#map.zoomTo(this.#map.getZoom() + by, { duration: 200 });
  }

  /** The next drag draws an area: it, or nothing when the hand did not move. */
  draw(): Promise<Box | undefined> {
    this.#stop?.();
    const map = this.#map;
    const canvas = map.getCanvas();
    map.dragPan.disable();
    map.touchZoomRotate.disable();
    canvas.style.cursor = "crosshair";
    return new Promise((resolve) => {
      let from: { x: number; y: number } | undefined;
      const at = (e: PointerEvent) => {
        const { left, top } = canvas.getBoundingClientRect();
        return { x: e.clientX - left, y: e.clientY - top };
      };
      const box = (to: { x: number; y: number }): Box => {
        const a = map.unproject([from?.x ?? 0, from?.y ?? 0]);
        const b = map.unproject([to.x, to.y]);
        return [
          Math.min(a.lng, b.lng),
          Math.min(a.lat, b.lat),
          Math.max(a.lng, b.lng),
          Math.max(a.lat, b.lat),
        ];
      };
      const over = (answer?: Box) => {
        this.#stop = undefined;
        canvas.removeEventListener("pointerdown", down, true);
        canvas.removeEventListener("pointermove", move, true);
        canvas.removeEventListener("pointerup", up, true);
        canvas.removeEventListener("pointercancel", cancel, true);
        map.dragPan.enable();
        map.touchZoomRotate.enable();
        map.touchZoomRotate.disableRotation();
        canvas.style.cursor = "";
        resolve(answer);
      };
      const cancel = () => over();
      const down = (e: PointerEvent) => {
        from = at(e);
        canvas.setPointerCapture(e.pointerId);
      };
      const move = (e: PointerEvent) => {
        if (from) this.choose(box(at(e)));
      };
      const up = (e: PointerEvent) => {
        const to = at(e);
        const far = from && Math.abs(to.x - from.x) > 4 && Math.abs(to.y - from.y) > 4;
        over(far ? box(to) : undefined);
      };
      canvas.addEventListener("pointerdown", down, true);
      canvas.addEventListener("pointermove", move, true);
      canvas.addEventListener("pointerup", up, true);
      canvas.addEventListener("pointercancel", cancel, true);
      this.#stop = cancel;
    });
  }

  resize() {
    this.#map.resize();
  }

  dispose() {
    this.#over = true;
    this.#stop?.();
    this.#map.remove();
  }
}
