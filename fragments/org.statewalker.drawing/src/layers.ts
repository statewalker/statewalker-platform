// How a drawing's tiles are drawn, in MapLibre's own words. All slots are drawn alike, so the page is
// sent the layers of one and how many slots there are: each of them stands for `f0`, `f1`, …, in the
// order slot by slot.

import { ZOOM } from "@statewalker/geo.shape-tiles";

/** A layer of MapLibre's style, its `source-layer` without the slot's number. */
export interface SlotLayer {
  id: string;
  type: "fill" | "line" | "symbol";
  layout: Record<string, unknown>;
  paint: Record<string, unknown>;
}

/** The fonts that the letters were measured in, which the page gives these names (client/font.ts). MapLibre takes the weight from the name
 * before it. */
export const FONTS = ["Drawing Latin", "Drawing Latin Ext", "Drawing Cyrillic"] as const;
/** MapLibre's last zoom, and one more: a size that grows with the zoom has to be said at each. */
const ZOOMS = Array.from({ length: 24 }, (_, zoom) => zoom);
/** A size in units of the drawing, as pixels at any zoom. */
const size = (of: string) => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  ...ZOOMS.flatMap((zoom) => [zoom, ["*", ["get", of], 2 ** (zoom - ZOOM)]]),
];
/** One that the page draws itself meanwhile is not seen twice. */
const seen = ["case", ["boolean", ["feature-state", "out"], false], 0, ["get", "o"]];

const area = (id: string): SlotLayer => ({
  id,
  type: "fill",
  layout: {},
  // smoothed by the canvas: with MapLibre's own way, two areas side by side show a line between them
  paint: { "fill-color": ["get", "c"], "fill-opacity": seen, "fill-antialias": false },
});

/** `f` areas, `l` lines, `g` areas over lines, `t` words (src/model/parts.ts). */
export const LAYERS: readonly SlotLayer[] = [
  area("f"),
  {
    id: "l",
    type: "line",
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": ["get", "c"], "line-width": size("w"), "line-opacity": seen },
  },
  area("g"),
  {
    id: "t",
    type: "symbol",
    layout: {
      "text-field": ["get", "t"],
      "text-font": [
        "case",
        ["==", ["get", "b"], 1],
        ["literal", ["Drawing Semibold", ...FONTS]],
        ["literal", ["Drawing Regular", ...FONTS]],
      ],
      "text-size": size("z"),
      "text-rotate": ["get", "r"],
      "text-rotation-alignment": "map",
      "text-pitch-alignment": "map",
      "text-letter-spacing": ["get", "e"],
      "text-max-width": 1000,
      "text-padding": 0,
      "text-allow-overlap": true,
      "text-ignore-placement": true,
      "symbol-z-order": "source",
    },
    paint: { "text-color": ["get", "c"], "text-opacity": seen },
  },
];
