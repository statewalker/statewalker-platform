// The scripts' test application: this fragment and what it requires, with a project of the nature
// "Scripts" in the mount "w". esbuild runs as a WASM module where the tests run inside workerd.

import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import git from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import preview from "@statewalker/fragment.preview";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";

export const SITE = "resource://w/tools";

if (testHost !== "node") {
  const { default: wasmModule } = await import("esbuild-wasm/esbuild.wasm?module");
  useEsbuild(esbuildFrom({ wasmModule }));
}

export async function start(
  sources: Record<string, string>,
  { settings = {} }: { settings?: Record<string, unknown> } = {},
) {
  const scripts = await fragmentPackage(new URL("..", import.meta.url));
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(files, filesServer),
      withServer(build, buildServer),
      withServer(git, gitServer),
      preview,
      scripts,
    ],
    // created here, with a mount
    { owner: "alice", again: true, settings },
  );
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["w"] });
  const write = (path: string, text: string) =>
    app.run(WriteFile, { uri: `${SITE}/${path}`, text });
  await write(".project/manifest.json", JSON.stringify({ name: "tools", natures: [api.ID] }));
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  const make = async () => {
    await app.run(Build, { project: "tools" });
    return (await app.run(ListProblems, { project: "tools" })).problems;
  };
  return { app, write, make, on: commandsOf(app, api) };
}
