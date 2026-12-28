// The Astro builder's server part, the package's `./server` entry, built and loaded apart from its
// runtime half: its instance's storage, where its engines keep their state (`stateServer` of
// org.statewalker.build), and the site's build (src/site.ts), in a Worker its host's Worker Loader
// loads where there is one.

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { lentFiles, stateServer } from "@statewalker/fragment.build/builder";
import type { AstroServerMethods } from "./api.js";
import { buildSite, placeOf } from "./site.js";

const methods = {
  place: ({ loader }) => placeOf(loader),
  build: ({ ask, loader }, files, output, outputPath, npm) =>
    buildSite(loader, lentFiles(ask, files), lentFiles(ask, output), outputPath, npm),
} satisfies ServerOf<AstroServerMethods>;

export const server = { ...stateServer, ...defineServer(methods) };
