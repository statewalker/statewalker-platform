// The style that a page's map is drawn with: Protomaps' layers in one of their colours, with the
// addresses of this fragment's own routes for the tiles, the fonts and the icons.

import { layers, namedFlavor } from "@protomaps/basemaps";
import { type Drawn, type Flavor, ID } from "./api.js";

const at = (path: string) => `fragment://${ID}/${path}`;

export function styleJson(
  flavor: Flavor,
  language: string,
  { rev, deepest, credits }: Drawn,
): Record<string, unknown> {
  return {
    version: 8,
    glyphs: at("fonts/{fontstack}/{range}.pbf"),
    sprite: at(`sprites/${flavor}`),
    sources: {
      base: {
        type: "vector",
        tiles: [at(`tiles/${rev}/{z}/{x}/{y}`)],
        maxzoom: deepest,
        attribution: credits,
        // where only a far look is here, it is shown larger
        sparse: true,
      },
    },
    layers: layers("base", namedFlavor(flavor), { lang: language }),
  };
}
