// The SQL pages' test application: this fragment and what it requires, with DuckDB as the host has
// it, on Node and inside workerd.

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
import tablesRuntime from "@statewalker/fragment.sql-tables";
import { type DuckDbParts, useDuckDb } from "@statewalker/fragment.sql-tables/engine";
import { server as tablesServer } from "@statewalker/fragment.sql-tables/server";
import filesRuntime from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import pages from "../src/index.js";
import { COSTS, PAGE } from "./costs.js";

const files = withServer(filesRuntime, filesServer);
const tables = withServer(tablesRuntime, tablesServer);

async function parts(): Promise<DuckDbParts> {
  if (testHost === "node")
    return (await import("@statewalker/fragment.sql-tables/node")).nodeDuckDb();
  const [duckdb, trampolines, parquet, excel, json] = await Promise.all(
    [
      import("../../org.statewalker.sql-tables/src/generated/duckdb.wasm?module"),
      import("../../org.statewalker.sql-tables/src/generated/trampolines.wasm?module"),
      import("../../org.statewalker.sql-tables/src/generated/parquet.wasm?module"),
      import("../../org.statewalker.sql-tables/src/generated/excel.wasm?module"),
      import("../../org.statewalker.sql-tables/src/generated/json.wasm?module"),
    ].map(async (module) => (await module).default),
  );
  return { duckdb, trampolines, extensions: { parquet, excel, json } } as DuckDbParts;
}
export const withEngine = () => useDuckDb(parts);

export const uri = (path: string) => `resource://notes/${path}`;
let esbuild: Promise<void> | undefined;
/** The same with scripts, inside workerd: a project "lab" of `sources`, built. */
export async function startWithScripts(sources: Record<string, string>) {
  esbuild ??= import("esbuild-wasm/esbuild.wasm?module").then(({ default: wasmModule }) =>
    useEsbuild(esbuildFrom({ wasmModule })),
  );
  await esbuild;
  const app = await testApplication(
    [
      l10n,
      workbench,
      files,
      withServer(build, buildServer),
      withServer(git, gitServer),
      preview,
      withServer(scripts, scriptsServer),
      tables,
      pages,
    ],
    { owner: "alice", again: true },
  );
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["notes"] });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: uri(`lab/${path}`), text });
  await write(".project/manifest.json", JSON.stringify({ name: "lab", natures: [SCRIPTS] }));
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  await app.run(Build, { project: "lab" });
  return { app, write };
}

export async function start(settings: Record<string, unknown> = {}) {
  const app = await testApplication([l10n, workbench, files, tables, pages], {
    owner: "alice",
    settings,
  });
  const write = (path: string, text: string) => app.run(WriteFile, { uri: uri(path), text });
  await write("cabin/costs.csv", COSTS);
  await write("cabin/costs.sql", PAGE);
  return { app, write };
}
