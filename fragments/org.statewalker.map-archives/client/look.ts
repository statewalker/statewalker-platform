// How a page's maps look, and what draws them: MapLibre with WebGL (./map), or Leaflet on plain canvases
// (./simple) where the browser has no WebGL or somebody chose it. Nothing here loads either of them.

import { type Flavor, ID } from "../src/api.js";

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

export const isDark = (flavor: Flavor) => flavor === "dark" || flavor === "black";
/** The colors of the outline of the land, and of the sea where no base map is. */
export const outlineColors = (flavor: Flavor) =>
  isDark(flavor) ? { land: "#42454d", sea: "#31353f" } : { land: "#e2dfda", sea: "#80deea" };

let webgl: boolean | undefined;
/** Whether this browser draws with WebGL 2, as MapLibre asks. */
export function hasWebGL(): boolean {
  if (webgl === undefined) {
    const context = document.createElement("canvas").getContext("webgl2");
    webgl = !!context;
    // a page has few of them
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webgl;
}

const KEY = `${ID}/drawing`;
/** Somebody's choice, when the browser refuses to keep it. */
let chosen = false;
/** Whether maps are drawn without WebGL here. It is this browser's own matter, and kept there: another
 * device of the same person may draw as it likes. */
export function drawsSimply(): boolean {
  if (!hasWebGL()) return true;
  try {
    return localStorage.getItem(KEY) === "simple";
  } catch {
    return chosen;
  }
}
export function drawSimply(simple: boolean): void {
  chosen = simple;
  try {
    if (simple) localStorage.setItem(KEY, "simple");
    else localStorage.removeItem(KEY);
  } catch {
    // for as long as the page is open
  }
  // other fragments' pages may have a copy of this module
  document.dispatchEvent(new Event(KEY));
}
/** Tells when that was chosen anew, in this page; answers what ends that. */
export function onDrawing(tell: () => void): () => void {
  document.addEventListener(KEY, tell);
  return () => document.removeEventListener(KEY, tell);
}
