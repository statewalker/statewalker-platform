// The deployments' test application: a place where projects are made (builders and git), and one with
// neither, where a release runs on.

import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import bundle from "@statewalker/fragment.build-bundle";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { server as bundleServer } from "@statewalker/fragment.build-bundle/server";
import modules from "@statewalker/fragment.build-modules";
import { server as modulesServer } from "@statewalker/fragment.build-modules/server";
import notebooks from "@statewalker/fragment.build-notebooks";
import { ID as NOTEBOOKS } from "@statewalker/fragment.build-notebooks/api";
import { server as notebooksServer } from "@statewalker/fragment.build-notebooks/server";
import git from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import preview from "@statewalker/fragment.preview";
import scripts from "@statewalker/fragment.scripts";
import * as scriptsApi from "@statewalker/fragment.scripts/api";
import { server as scriptsServer } from "@statewalker/fragment.scripts/server";
import workers from "@statewalker/fragment.workers";
import * as workersApi from "@statewalker/fragment.workers/api";
import { server as workersServer } from "@statewalker/fragment.workers/server";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";

export const SITE = "resource://w/tools";
export const LIVE = "resource://deployed/tools";

if (testHost !== "node") {
  const { default: wasmModule } = await import("esbuild-wasm/esbuild.wasm?module");
  useEsbuild(esbuildFrom({ wasmModule }));
}

/** What an application needs to run releases. */
const running = async () => [
  l10n,
  workbench,
  withServer(files, filesServer),
  preview,
  withServer(scripts, scriptsServer),
  withServer(workers, workersServer),
  await fragmentPackage(new URL("..", import.meta.url)),
];

/** Where a host has its public addresses. */
export const ADDRESSES = { PUBLIC_ORIGIN: "https://{name}.sites.example.org" };

/** An application with neither builders nor git, with no runtime yet. */
export const startAlone = async () =>
  testApplication(await running(), { owner: "alice", env: ADDRESSES });

export async function start(sources: Record<string, string>, scriptsManifest: object = {}) {
  const app = await testApplication(
    [
      ...(await running()),
      withServer(build, buildServer),
      withServer(notebooks, notebooksServer),
      withServer(bundle, bundleServer),
      withServer(modules, modulesServer),
      withServer(git, gitServer),
    ],
    { owner: "alice", again: true, env: ADDRESSES },
  );
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["w"] });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: `${SITE}/${path}`, text });
  const manifest = {
    // nothing is fetched from npm
    builders: [{ id: NOTEBOOKS, packages: "cdn" }],
    name: "tools",
    natures: [scriptsApi.ID, NOTEBOOKS],
    scripts: scriptsManifest,
  };
  await write(".project/manifest.json", JSON.stringify(manifest));
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  return {
    ...{ app, write, on: commandsOf(app, api), scripts: commandsOf(app, scriptsApi) },
    workers: commandsOf(app, workersApi),
  };
}

/** Counts its runs, and answers which code it is. */
export const COUNT = (code: string) => `export default async (_, { sql, vars, files }) => {
  await sql("create table if not exists runs (id integer primary key)");
  await sql("insert into runs default values");
  const [{ n }] = await sql("select count(*) as n from runs");
  const note = await files.read("notes.md");
  return { code: ${JSON.stringify(code)}, n, city: vars.CITY ?? null, note: note ? await note.text() : null };
};
`;
