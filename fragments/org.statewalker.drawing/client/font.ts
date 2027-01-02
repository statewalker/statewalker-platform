// The letters that the server measured (src/model/letters.ts), for MapLibre to draw with: the page may
// be set in another font.

import type { FONTS } from "../src/layers.js";

const FILES: Record<(typeof FONTS)[number], URL> = {
  "Drawing Latin": new URL(
    "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
    import.meta.url,
  ),
  "Drawing Latin Ext": new URL(
    "@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2",
    import.meta.url,
  ),
  "Drawing Cyrillic": new URL(
    "@fontsource-variable/geist/files/geist-cyrillic-wght-normal.woff2",
    import.meta.url,
  ),
};

/** Once: MapLibre loads each when a text needs it. */
export function addFonts(): void {
  for (const [name, url] of Object.entries(FILES))
    if (![...document.fonts].some((face) => face.family.replaceAll('"', "") === name))
      document.fonts.add(new FontFace(name, `url(${url.href})`, { weight: "100 900" }));
}
