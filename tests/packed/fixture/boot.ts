// Builds the probe application with @statewalker/devkit.app.node and boots it on Node, in a folder
// outside the platform's workspace where only the packed first-publish set is installed
// (tests/packed/run.ts copies it there). Exits non-zero when either step fails.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { appBuilder } from "@statewalker/devkit.app.node";
import { type HostApp, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { probeApp } from "./application.ts";
import { catalog } from "./catalog.ts";
import { Echo } from "./fragment/src/api.ts";

const root = new URL(".", import.meta.url).pathname;
const modules = `${root}node_modules/@statewalker`;

/** The probe's own folder; a core fragment's in its package (its `src/`, which the tarball ships),
 * and a default translation sidecar (`<host>.l10n`) in its host package's `src/l10n/`. */
const fragmentFolder = (id: string): string => {
  if (id === "org.example.packed-probe") return `${root}fragment/src`;
  const host = /^(.+)\.l10n$/.exec(id)?.[1];
  if (host) return `${modules}/${host}/src/l10n`;
  const folder = `${modules}/${id}/src`;
  assert.ok(existsSync(folder), `no package folder for fragment ${id}`);
  return folder;
};

const builds = appBuilder({ root, catalog, fragmentFolder });
const app: HostApp = { root, name: "packed-probe", catalog, ...builds };

await builds.buildWorkerd();
assert.ok(existsSync(`${root}workerd/worker.js`), "the build wrote no workerd/worker.js");
console.log("built workerd/worker.js");

const RT = "alice/probe";
await runOnHost(app, "node", async ({ api, restart }) => {
  await api("runtime", RT, "create", { id: RT, owner: "alice", application: probeApp.id });
  const run = () => api("runtime", RT, "run", Echo.id, { text: "packed" });
  assert.deepEqual(await run(), { text: "echo: packed" });
  await restart();
  assert.deepEqual(await run(), { text: "echo: packed" });
});
console.log("booted on Node: the probe answered before and after a sleep");
