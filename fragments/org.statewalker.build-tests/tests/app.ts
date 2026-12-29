// The test runner's test application: this fragment and what it requires, with a project written
// through the files' commands, as a page or an agent writes it. On workerd it has the host's Worker
// Loader; on Node there is none.

import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { type AnyFragment, withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { BuildStatus } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import files from "@statewalker/system.files";
import { Delete, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { ID, ListTests, type TestReport } from "../src/api.js";

if (testHost !== "node") {
  // @ts-expect-error: a compiled module, as a Worker imports it
  const { default: wasmModule } = await import("esbuild-wasm/esbuild.wasm");
  useEsbuild(esbuildFrom({ wasmModule }));
}

const tests = await fragmentPackage(new URL("..", import.meta.url));
const FRAGMENTS: AnyFragment[] = [
  l10n,
  workbench,
  withServer(files, filesServer),
  withServer(build, buildServer),
  tests,
];

export const SITE = "resource://notes/sums";

export async function project(own: Record<string, string>, extra: AnyFragment[] = []) {
  const app = await testApplication([...FRAGMENTS, ...extra], { owner: "alice" });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: `${SITE}/${path}`, text });
  const remove = (path: string) => app.run(Delete, { uri: `${SITE}/${path}`, confirm: false });
  await write(".project/manifest.json", JSON.stringify({ name: "sums" }));
  for (const [path, text] of Object.entries(own)) await write(path, text);
  const results = async (): Promise<Record<string, TestReport["files"][number]>> =>
    Object.fromEntries(
      ((await app.run(ListTests)) as TestReport).files.map((f) => [f.path, f] as const),
    );
  const state = async () =>
    ((await app.run(BuildStatus)) as { builds: { builder: string; state: string }[] }).builds.find(
      (b) => b.builder === ID,
    )?.state;
  /** Waits until `check` holds. */
  const until = async <T>(check: () => Promise<T | undefined | false>): Promise<T> => {
    const end = Date.now() + 30_000;
    for (;;) {
      const v = await check();
      if (v) return v;
      if (Date.now() > end) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  return { app, write, remove, results, state, until };
}
