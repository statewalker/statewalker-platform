// A map in a page, drawn from the base maps of this server: its style, tiles, fonts and icons are all
// addresses of the fragment's own routes. Maps of other fragments begin with it too (`./map`).

import type { ClientContext } from "@statewalker/core.sdk/client";
import { FRAGMENT, fragmentAddresses } from "@statewalker/core.shell.browser";
import {
  addProtocol,
  Map as MapLibre,
  type MapOptions,
  type StyleSpecification,
  setWorkerUrl,
} from "maplibre-gl";
import { type Drawn, type Flavor, ID, styleOf } from "../src/api.js";
import outline from "./generated/land.js";

setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

/** The language of the names on a map: the page's. */
export const languageOf = (document: Document = globalThis.document) =>
  /^[a-z]{2,3}/.exec(document.documentElement.lang.toLowerCase())?.[0] ?? "en";
/** The look that suits the page. */
export const flavorOf = (document: Document = globalThis.document): Flavor =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

/** Tells when the page has another look or another language; answers what ends that. */
export function onLook(tell: () => void, document: Document = globalThis.document): () => void {
  const of = () => `${flavorOf(document)}/${languageOf(document)}`;
  let now = of();
  const observer = new MutationObserver(() => {
    const next = of();
    if (next !== now) tell();
    now = next;
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "lang"],
  });
  return () => observer.disconnect();
}

const LAND = { light: "#e2dfda", dark: "#42454d" };
const SEA = { light: "#80deea", dark: "#31353f" };
const isDark = (flavor: Flavor) => flavor === "dark" || flavor === "black";

/** The style of the base maps, over the outline of the land of the whole world: that alone is seen
 * where no base map is. */
export async function baseStyle(
  context: Pick<ClientContext, "request">,
  drawn: Drawn,
  flavor: Flavor,
  language: string,
): Promise<StyleSpecification> {
  const shade = isDark(flavor) ? "dark" : "light";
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
        layers: [
          { id: "background", type: "background", paint: { "background-color": SEA[shade] } },
        ],
      };
  const [background, ...layers] = style.layers;
  return {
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
      { id: "land", type: "fill", source: "land", paint: { "fill-color": LAND[shade] } },
      ...layers,
    ],
  };
}

/** A map in `container`. MapLibre's own style sheet is not needed: the page has its own buttons, and has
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
    dragRotate: false,
    pitchWithRotate: false,
    renderWorldCopies: false,
    ...options,
  });
  map.touchZoomRotate.disableRotation();
  // what its style sheet would say: a finger moves the map, not the page around it
  map.getCanvas().style.touchAction = "none";
  map.getCanvas().style.outlineOffset = "-2px";
  map.getCanvasContainer().style.cursor = "grab";
  map.on("error", ({ error }) => console.warn("The map:", error?.message));
  return map;
}
