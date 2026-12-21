// The Standard Schema test application's build, on @statewalker/devkit.app-shell.node's builder:
// workerd/ (the Worker for workerd) and cloudflare/ (the runtime's Worker and the fragment's own).
// run.ts runs it on a host.

import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "./catalog.ts";

export const root = new URL(".", import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  // each fragment's folder: index.ts and server.ts
  fragmentFolder: (id) =>
    id === "org.example.valibot-only" ? `${root}valibot-only` : `${root}fragment`,
});

/** The test application, as @statewalker/devkit.app-shell.node/hosts runs it (run.ts). */
export const app: HostApp = {
  root,
  name: "standard-schema",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
