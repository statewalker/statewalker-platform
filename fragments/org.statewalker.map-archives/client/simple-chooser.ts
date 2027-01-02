// The map where a region is chosen, as ./chooser has it, without WebGL.

import type { ClientContext } from "@statewalker/core.sdk/client";
import * as L from "leaflet";
import type { Box, Drawn, Flavor, Region } from "../src/api.js";
import { type Choosing, drawnBox, REGION_COLORS } from "./choosing.js";
import { type SimpleMap, simpleBase, simpleMapIn, ZOOM } from "./simple.js";

const boundsOf = ([w, s, e, n]: Box): L.LatLngBoundsExpression => [
  [s, w],
  [n, e],
];

export class SimpleChooser implements Choosing {
  #its: SimpleMap;
  #boxes: L.LayerGroup;
  #here: readonly Box[] = [];
  #chosen: Box | undefined;
  #stop: (() => void) | undefined;

  constructor(
    private readonly context: ClientContext,
    container: HTMLElement,
    drawn: Drawn,
    private flavor: Flavor,
    language: string,
  ) {
    this.#its = simpleMapIn(container, simpleBase(context, drawn, flavor, language), {
      ...{ center: [10, 30], zoom: 0.6, maxZoom: 16 },
    });
    this.#boxes = L.layerGroup().addTo(this.#its.map);
  }

  async restyle(drawn: Drawn, flavor: Flavor, language: string) {
    this.flavor = flavor;
    const drawing = simpleBase(this.context, drawn, flavor, language);
    this.#its.background(drawing.background);
    this.#its.tiles.show(drawing);
    this.#show();
  }

  #show() {
    const colors = REGION_COLORS[this.flavor === "dark" ? "dark" : "light"];
    this.#boxes.clearLayers();
    const put = (box: Box, color: string, fillOpacity: number, weight: number) =>
      L.rectangle(boundsOf(box), { color, fillOpacity, weight, interactive: false }).addTo(
        this.#boxes,
      );
    for (const box of this.#here) put(box, colors.here, 0.06, 1.5);
    if (this.#chosen) put(this.#chosen, colors.chosen, 0.12, 2);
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

  look(box: Box) {
    this.#its.map.fitBounds(boundsOf(box), { padding: [40, 40], maxZoom: 16 + ZOOM });
  }

  draw(): Promise<Box | undefined> {
    this.#stop?.();
    const { map } = this.#its;
    const hands = [map.dragging, map.boxZoom, map.touchZoom];
    for (const hand of hands) hand?.disable();
    const element = map.getContainer();
    const { box, stop } = drawnBox(
      element,
      ({ x, y }) => map.containerPointToLatLng([x, y]),
      (box) => this.choose(box),
    );
    this.#stop = stop;
    return box.finally(() => {
      // another drawing may have begun meanwhile
      if (this.#stop !== stop) return;
      this.#stop = undefined;
      for (const hand of hands) hand?.enable();
      element.style.cursor = "grab";
    });
  }

  resize() {
    this.#its.map.invalidateSize({ animate: false });
  }

  dispose() {
    const stop = this.#stop;
    this.#stop = undefined;
    stop?.();
    this.#its.dispose();
  }
}
