// The Astro builder's server part, the package's `./server` entry, built and loaded apart from its
// runtime half: its instance's storage, where its engines keep their state (`stateServer` of
// org.statewalker.build), and the build in a Worker its host's Worker Loader loads (src/isolate.ts,
// checked against the gateway's interface, `ServerOf<AstroServerApi>`).

import { stateServer } from "@statewalker/fragment.build/builder";
import { isolateServer } from "./isolate.js";

export const server = { ...stateServer, ...isolateServer };
