// The bundle builder's server part, the package's `./server` entry, built and loaded apart
// from its runtime half: its instance's storage, where its builder's engines keep their state
// (webrun-files-rpc over the instance's SQLite storage, `stateServer` of org.statewalker.build),
// and what bundles an entry (src/bundling.ts).

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { lentFiles, stateServer } from "@statewalker/fragment.build/builder";
import type { BundleServerApi } from "./api.js";
import { bundleEntry } from "./bundling.js";

const methods = {
  bundle: ({ ask }, files, output, entry, out, config) =>
    bundleEntry(lentFiles(ask, files), lentFiles(ask, output), entry, out, config),
} satisfies ServerOf<BundleServerApi>;

export const server = { ...stateServer, ...defineServer(methods) };
