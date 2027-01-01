// The SQL fragment's test application: this fragment and what it requires, with DuckDB as the host
// has it, on Node and inside workerd.

import { testApplication, testHost } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { Build } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import git from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import preview from "@statewalker/fragment.preview";
import scripts from "@statewalker/fragment.scripts";
import { ID as SCRIPTS } from "@statewalker/fragment.scripts/api";
import { server as scriptsServer } from "@statewalker/fragment.scripts/server";
import filesRuntime from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { useDuckDb } from "../src/engine/index.js";
import type { DuckDbParts } from "../src/engine/parts.js";
import runtime from "../src/index.js";
import { server } from "../src/server.js";

export const files = withServer(filesRuntime, filesServer);
export const sql = withServer(runtime, server);

async function parts(): Promise<DuckDbParts> {
  if (testHost === "node") return (await import("../src/engine/node.js")).nodeDuckDb();
  const [duckdb, trampolines, parquet, excel, json] = await Promise.all(
    [
      import("../src/generated/duckdb.wasm?module"),
      import("../src/generated/trampolines.wasm?module"),
      import("../src/generated/parquet.wasm?module"),
      import("../src/generated/excel.wasm?module"),
      import("../src/generated/json.wasm?module"),
    ].map(async (module) => (await module).default),
  );
  return { duckdb, trampolines, extensions: { parquet, excel, json } } as DuckDbParts;
}
export const withEngine = () => useDuckDb(parts);

export const uri = (path: string) => `resource://notes/${path}`;
export const CITIES = `city,country,amount
Bergen,Norway,10.5
Oslo,Norway,20
Paris,France,
Bergen,Norway,4.5
`;

export async function start(settings: Record<string, unknown> = {}) {
  const app = await testApplication([l10n, workbench, files, sql], { owner: "alice", settings });
  const write = (path: string, text: string) => app.run(WriteFile, { uri: uri(path), text });
  await write("data/cities.csv", CITIES);
  return { app, write };
}

let esbuild: Promise<void> | undefined;
/** What builds the scripts, once for all tests of a file. */
const withEsbuild = () => {
  esbuild ??= import("esbuild-wasm/esbuild.wasm?module").then(({ default: wasmModule }) =>
    useEsbuild(esbuildFrom({ wasmModule })),
  );
  return esbuild;
};

/** The same with scripts, inside workerd: a project "lab" of `sources`, built. */
export async function startWithScripts(sources: Record<string, string>) {
  await withEsbuild();
  const app = await testApplication(
    [
      l10n,
      workbench,
      files,
      withServer(build, buildServer),
      withServer(git, gitServer),
      preview,
      withServer(scripts, scriptsServer),
      sql,
    ],
    { owner: "alice", again: true },
  );
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["notes"] });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: uri(`lab/${path}`), text });
  await write(".project/manifest.json", JSON.stringify({ name: "lab", natures: [SCRIPTS] }));
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  const make = () => app.run(Build, { project: "lab" });
  await make();
  return { app, write, make };
}
