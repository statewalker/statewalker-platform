// The prototype's Worker builds, on @statewalker/devkit.app-shell.node's builder (as
// apps/template's): the rewritten fragments from fragments/ here, the others from the repository.

import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../catalog.ts";

export const root = new URL("..", import.meta.url).pathname;
const REWRITTEN = ["org.statewalker.hello", "org.statewalker.notes"];

const fragmentFolder = (id: string): string =>
  REWRITTEN.includes(id)
    ? `${root}fragments/${id}/src`
    : new URL(`../../../fragments/${id}/src`, import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder,
  vendor: [{ from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." }],
});

export const app: HostApp = {
  root,
  name: "declaration-api",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
