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

setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

/** The language of the names on a map: the page's. */
export const languageOf = (document: Document = globalThis.document) =>
  /^[a-z]{2,3}/.exec(document.documentElement.lang.toLowerCase())?.[0] ?? "en";
/** The look that suits the page. */
export const flavorOf = (document: Document = globalThis.document): Flavor =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

/** The style of the base maps; without any, a sheet of paper. */
export async function baseStyle(
  context: Pick<ClientContext, "request">,
  drawn: Drawn,
  flavor: Flavor,
  language: string,
): Promise<StyleSpecification> {
  if (!drawn.regions)
    return {
      version: 8,
      sources: {},
      layers: [
        {
          id: "background",
          type: "background",
          paint: { "background-color": flavor === "dark" ? "#31353f" : "#80deea" },
        },
      ],
    };
  const url = `${FRAGMENT}://${ID}/${styleOf(drawn.rev, flavor, language)}`;
  return (await fragmentAddresses(context)({ url, type: "json" })).data;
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
  map.on("error", ({ error }) => console.warn("The map:", error?.message));
  return map;
}
