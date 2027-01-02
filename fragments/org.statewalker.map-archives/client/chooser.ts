// The map where a region is chosen: the land of the world in outline, what is here already over it, and
// the area that somebody draws.

import type { ClientContext } from "@statewalker/core.sdk/client";
import type { GeoJSONSource, Map as MapLibre, StyleSpecification } from "maplibre-gl";
import type { Box, Drawn, Flavor, Region } from "../src/api.js";
import { type Choosing, drawnBox, REGION_COLORS } from "./choosing.js";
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

/** The base maps' style with the boxes above all. */
function withBoxes(style: StyleSpecification, flavor: Flavor): StyleSpecification {
  const { here, chosen } = REGION_COLORS[flavor === "dark" ? "dark" : "light"];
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
      here: { type: "geojson", data: areasOf([]) },
      chosen: { type: "geojson", data: areasOf([]) },
    },
    layers: [...style.layers, ...box("here", here, 0.06, 1.5), ...box("chosen", chosen, 0.12, 2)],
  };
}

export class Chooser implements Choosing {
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

  /** The next drag draws an area: it, or nothing when the hand did not move. */
  draw(): Promise<Box | undefined> {
    this.#stop?.();
    const map = this.#map;
    map.dragPan.disable();
    map.touchZoomRotate.disable();
    const { box, stop } = drawnBox(
      map.getCanvas(),
      ({ x, y }) => map.unproject([x, y]),
      (box) => this.choose(box),
    );
    this.#stop = stop;
    return box.finally(() => {
      // another drawing may have begun meanwhile
      if (this.#stop !== stop) return;
      this.#stop = undefined;
      if (this.#over) return;
      map.dragPan.enable();
      map.touchZoomRotate.enable();
      map.touchZoomRotate.disableRotation();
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
