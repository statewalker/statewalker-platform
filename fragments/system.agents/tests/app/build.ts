// The agents test application's build, on @statewalker/devkit.app-shell.node's builder: workerd/
// (the Worker CellB on Node runs, the harness's classes in it).
import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { ID as AGENTS } from "../../src/api.ts";
import { catalog } from "./catalog.ts";
import { PROBE } from "./probe/index.ts";

export const root = new URL(".", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: this package's src for system.agents, the others'
 * `fragments/<id>/src` in the repository. */
const fragmentFolder = (id: string): string =>
  id === AGENTS
    ? new URL("../../src", import.meta.url).pathname
    : id === PROBE
      ? new URL("./probe", import.meta.url).pathname
      : new URL(`../../../${id}/src`, import.meta.url).pathname;

export const { buildWorkerd, buildWeb, buildCloudflare } = appBuilder({
  root,
  catalog,
  fragmentFolder,
});

export const app: HostApp = {
  root,
  name: "system-agents",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
};
