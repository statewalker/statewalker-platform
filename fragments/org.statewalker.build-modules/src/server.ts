// The modules builder's server part, the package's `./server` entry, built and loaded apart
// from its runtime half: its instance's storage, where its builder's engines keep their state
// (webrun-files-rpc over the instance's SQLite storage, `stateServer` of org.statewalker.build),
// what transforms a module (src/transform.ts), and what
// makes a stylesheet of Tailwind (src/style.ts).

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { stateServer } from "@statewalker/fragment.build/builder";
import type { ModulesServerApi } from "./api.js";
import { compileStyle } from "./style.js";
import { transformModule } from "./transform.js";

const methods = {
  transform: (_, path, source, options) => transformModule(path, source, options),
  style: (_, sheet) => compileStyle(sheet),
} satisfies ServerOf<ModulesServerApi>;

export const server = { ...stateServer, ...defineServer(methods) };
