// The scenario on the in-process host: SqliteFilesApi on stand-in Durable Object storage, and a
// project in a temporary directory through the node backend; every call through the edge.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { devLogin, s3Target, userOf, viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { scenario } from "../scripts/scenario.ts";
import "@statewalker/core.host.node/backends";
import "../src/hosts/backends.ts";
import { localHost } from "@statewalker/core.host.node";

test("the scenario, in process", async () => {
  const h = localHost(catalog, { debug: true });
  const login = devLogin(h.fetch);
  const api = viaFetch(h.fetch, login); // through the edge, as on the Worker hosts
  const dir = mkdtempSync(`${tmpdir()}/platform-model-`);
  await scenario({
    api,
    // signed in as the runtime's user, as on the other hosts: a connection's actions act for it
    connect: async (name, kind) => h.connectWith(await login(userOf(name)), name, kind),
    restart: async () => h.sleep(),
    mounts: [
      { backend: "node", root: dir, onDisk: async (p) => readFileSync(`${dir}/${p}`, "utf8") },
    ],
    s3: await s3Target("vitest"),
    log: () => {},
  });
  h.sleep();
});
