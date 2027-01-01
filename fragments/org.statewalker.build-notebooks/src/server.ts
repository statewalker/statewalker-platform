// The notebooks builder's server part, the package's `./server` entry, built and loaded apart
// from its runtime half: its instance's storage, where its builder's engines keep their state
// (webrun-files-rpc over the instance's SQLite storage, `stateServer` of org.statewalker.build),
// and what makes a notebook's page (src/page.ts) and a module that a page imports (src/modules.ts).

import { defineServer, type ServerOf } from "@statewalker/core.sdk";
import { stateServer } from "@statewalker/fragment.build/builder";
import type { NotebooksServerApi } from "./api.js";
import { moduleOf } from "./modules.js";
import { fetchPackage } from "./packages.js";
import { pageOf } from "./page.js";

const methods = {
  page: async (_, path, text, urls, site, sql) => pageOf(path, text, urls, site, sql),
  module: (_, path, source, cdn) => moduleOf(path, source, cdn),
  fetched: (_, url, origin) => fetchPackage(url, origin),
} satisfies ServerOf<Pick<NotebooksServerApi, "page" | "module" | "fetched">>;

export const server = { ...stateServer, ...defineServer(methods) };
