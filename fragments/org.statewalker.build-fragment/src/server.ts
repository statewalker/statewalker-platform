// The fragment builder's server part, the package's `./server` entry: its instance's storage,
// where its builder's engines keep their state (`stateServer` of org.statewalker.build), and
// esbuild (src/bundling.ts), Tailwind (src/styles.ts) and the Worker that runs a definition
// (src/definition.ts).

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { lentFiles, stateServer } from "@statewalker/fragment.build/builder";
import type { FragmentServerApi } from "./api.js";
import { bundleHalf, declaredBy, factsOf } from "./bundling.js";
import { stylesOf } from "./styles.js";

const methods = {
  half: ({ ask }, files, half, entry, config) =>
    bundleHalf(lentFiles(ask, files), half, entry, config),
  facts: (_ctx, index, api) => factsOf(index, api),
  run: ({ loader }, code) => declaredBy(loader, code),
  styles: ({ ask }, files, id, client, own) => stylesOf(lentFiles(ask, files), id, client, own),
} satisfies ServerOf<FragmentServerApi>;

export const server = { ...stateServer, ...defineServer(methods) };
