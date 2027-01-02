// The Workers' test application: a project with a `wrangler.json` in the mount "w", built and asked
// through the preview's own functions, as its page does.

import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import build from "@statewalker/fragment.build";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { server as buildServer } from "@statewalker/fragment.build/server";
import bundle from "@statewalker/fragment.build-bundle";
import { esbuildFrom, useEsbuild } from "@statewalker/fragment.build-bundle/esbuild";
import { server as bundleServer } from "@statewalker/fragment.build-bundle/server";
import modules from "@statewalker/fragment.build-modules";
import { server as modulesServer } from "@statewalker/fragment.build-modules/server";
import preview from "@statewalker/fragment.preview";
import { askPage } from "@statewalker/fragment.preview/pages";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";

export const SITE = "resource://w/shop";
export const MAIN = "src/worker.ts";

if (testHost !== "node") {
  const { default: wasmModule } = await import("esbuild-wasm/esbuild.wasm?module");
  useEsbuild(esbuildFrom({ wasmModule }));
}

/** The settings of a Worker with the Durable Object classes given, each bound by its name in
 * capitals. */
export const settings = (classes: string[] = [], more: object = {}) =>
  JSON.stringify({
    name: "shop",
    main: MAIN,
    compatibility_date: "2026-01-01",
    durable_objects: {
      bindings: classes.map((c) => ({ name: c.toUpperCase(), class_name: c })),
    },
    migrations: [{ tag: "v1", new_sqlite_classes: classes }],
    ...more,
  });

export async function start(sources: Record<string, string>) {
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(files, filesServer),
      withServer(build, buildServer),
      withServer(bundle, bundleServer),
      withServer(modules, modulesServer),
      preview,
      await fragmentPackage(new URL("..", import.meta.url)),
    ],
    { owner: "alice", again: true },
  );
  const { runtime: id, application } = app;
  await app.call("create", { id, owner: "alice", application: application.id, mounts: ["w"] });
  const write = (path: string, text: string, project = SITE) =>
    app.run(WriteFile, { uri: `${project}/${path}`, text });
  await write(".project/manifest.json", JSON.stringify({ name: "shop" }));
  for (const [path, text] of Object.entries(sources)) await write(path, text);
  const problems = async () => (await app.run(ListProblems, { project: "shop" })).problems;
  const make = async () => {
    await app.run(Build, { project: "shop" });
    return problems();
  };
  const token = await app.host.login("alice");
  /** What the holder of a token is answered by the project's page. */
  const as =
    (token: string) =>
    (path: string, init?: RequestInit, main = MAIN): Promise<Response> =>
      askPage(
        (to, { method, headers, body }) =>
          app.host.fetch(
            new Request(`http://local/runtimes/${app.runtime}/fragments/${api.ID}/${to}`, {
              method,
              headers: { ...headers, authorization: `Bearer ${token}` },
              body: body as BodyInit,
            }),
          ),
        { project: SITE, file: `${SITE}/${main}` },
        new Request(`http://ps-x.localhost${path}`, init),
      );
  return { app, write, make, problems, on: commandsOf(app, api), as, ask: as(token) };
}
