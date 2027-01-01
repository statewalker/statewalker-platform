// The test runner's server part, the package's `./server` entry: its instance's storage, where its
// engines keep their state and the results are kept, and the runner (./run.ts), in a Worker of the
// host's Worker Loader.

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { lentFiles, stateServer } from "@statewalker/fragment.build/builder";
import type { TestsServerApi } from "./api.js";
import { runTest } from "./run.js";

const methods = {
  run: ({ ask, loader, shipped }, files, path, config) =>
    runTest(loader, lentFiles(ask, files), path, config, shipped),
} satisfies ServerOf<TestsServerApi>;

export const server = { ...stateServer, ...defineServer(methods) };
