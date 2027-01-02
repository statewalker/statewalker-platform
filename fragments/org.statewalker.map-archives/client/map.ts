// A map in a page, drawn from the base maps of this server: its style, tiles, fonts and icons are all
// addresses of the fragment's own routes. Maps of other fragments begin with it too (`./map`).

import type { ClientContext } from "@statewalker/core.sdk/client";
import { FRAGMENT, fragmentAddresses } from "@statewalker/core.shell.browser";
import {
  addProtocol,
  Map as MapLibre,
  type MapOptions,
  type SourceSpecification,
  type StyleSpecification,
  setWorkerUrl,
} from "maplibre-gl";
import { type Drawn, type Flavor, heightsOf, ID, type Relief, styleOf } from "../src/api.js";
import outline from "./generated/land.js";
import { isDark, outlineColors } from "./look.js";

setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

/** How the heights of the ground are shown: by light and shadow, or as ground with hills as well. */
export type Ground = "shaded" | "ground";

/** The style `base` with the heights: their shadows lie on the land, and under water, roads and
 * names. */
export function withRelief(
  base: StyleSpecification,
  relief: Relief,
  flavor: Flavor,
  ground: Ground,
): StyleSpecification {
  const source: SourceSpecification = {
    type: "raster-dem",
    tiles: [`${FRAGMENT}://${ID}/${heightsOf(relief.rev)}`],
    encoding: "terrarium",
    tileSize: 512,
    maxzoom: relief.deepest,
    bounds: relief.box,
  };
  // another name with other heights: the ground would go on with the old ones else
  const name = `ground:${relief.rev}`;
  const water = base.layers.findIndex((l) => "source-layer" in l && l["source-layer"] === "water");
  const layers = [...base.layers];
  layers.splice(water < 0 ? layers.length : water, 0, {
    id: "relief",
    type: "hillshade",
    source: "relief",
    paint: isDark(flavor)
      ? {
          "hillshade-shadow-color": "#000",
          "hillshade-highlight-color": "#9aa3b5",
          "hillshade-exaggeration": 0.35,
        }
      : { "hillshade-shadow-color": "#4a443c", "hillshade-highlight-color": "#fff" },
  });
  return {
    ...base,
    // the ground reads its heights in another way than the shadows do: each has a source
    sources: {
      ...base.sources,
      relief: source,
      ...(ground === "ground" && { [name]: source }),
    },
    layers,
    ...(ground === "ground" && {
      terrain: { source: name, exaggeration: 1 },
      sky: {
        "sky-color": isDark(flavor) ? "#1b2230" : "#9fc9e8",
        "horizon-color": isDark(flavor) ? "#3a4150" : "#eef3f6",
        "fog-color": isDark(flavor) ? "#2a2f3a" : "#eef3f6",
        "sky-horizon-blend": 0.6,
        "horizon-fog-blend": 0.6,
        "fog-ground-blend": 0.8,
      },
    }),
  };
}

/** The style of the base maps, over the outline of the land of the whole world: that alone is seen
 * where no base map is. */
export async function baseStyle(
  context: Pick<ClientContext, "request">,
  drawn: Drawn,
  flavor: Flavor,
  language: string,
  ground?: Ground,
): Promise<StyleSpecification> {
  const { land, sea } = outlineColors(flavor);
  const style: StyleSpecification = drawn.regions
    ? (
        await fragmentAddresses(context)({
          url: `${FRAGMENT}://${ID}/${styleOf(drawn.rev, flavor, language)}`,
          type: "json",
        })
      ).data
    : {
        version: 8,
        sources: {},
        layers: [{ id: "background", type: "background", paint: { "background-color": sea } }],
      };
  const [background, ...layers] = style.layers;
  const whole: StyleSpecification = {
    ...style,
    sources: {
      ...style.sources,
      land: {
        type: "geojson",
        data: { type: "MultiPolygon", coordinates: JSON.parse(outline) },
      },
    },
    layers: [
      ...(background ? [background] : []),
      { id: "land", type: "fill", source: "land", paint: { "fill-color": land } },
      ...layers,
    ],
  };
  return ground && drawn.relief ? withRelief(whole, drawn.relief, flavor, ground) : whole;
}

/** Whether a hand and the keys turn the map and tilt it. */
export function turnable(map: MapLibre, turns: boolean): void {
  const how = turns ? "enable" : "disable";
  map.dragRotate[how]();
  map.touchPitch[how]();
  map.touchZoomRotate[turns ? "enableRotation" : "disableRotation"]();
  map.keyboard[turns ? "enableRotation" : "disableRotation"]();
}

/** A map in `container`, seen from above and with north up (but see `turnable`). MapLibre's own style sheet is not needed: the page has its own buttons, and has
 * to show the credits. Throws where the page has no WebGL. */
export function mapIn(
  context: Pick<ClientContext, "request">,
  container: HTMLElement,
  style: StyleSpecification,
  options: Partial<MapOptions> = {},
): MapLibre {
  addProtocol(FRAGMENT, fragmentAddresses(context));
  const map = new MapLibre({
    container,
    style,
    attributionControl: false,
    fadeDuration: 0,
    renderWorldCopies: false,
    ...options,
  });
  turnable(map, false);
  // what its style sheet would say: a finger moves the map, not the page around it
  map.getCanvas().style.touchAction = "none";
  map.getCanvas().style.outlineOffset = "-2px";
  map.getCanvasContainer().style.cursor = "grab";
  map.on("error", ({ error }) => console.warn("The map:", error?.message));
  return map;
}
