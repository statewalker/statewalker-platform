// The scenario on the in-process host: SqliteFilesApi on stand-in Durable Object storage, and a
// project in a temporary directory through the node backend.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { s3Target } from "../scripts/s3-target.ts";
import { type Api, scenario } from "../scripts/scenario.ts";
import "../src/hosts/node-backends.ts";
import { localHost } from "../src/hosts/local-host.ts";

test("the scenario, in process", async () => {
  const h = localHost(catalog);
  const api: Api = async (kind, name, method, ...args) =>
    JSON.parse(JSON.stringify((await h.api(kind, name, method, ...args)) ?? null)) ?? undefined;
  const dir = mkdtempSync(`${tmpdir()}/platform-model-`);
  await scenario({
    api,
    connect: async (name, kind) => h.connect(name, kind),
    restart: async () => h.sleep(),
    mounts: [
      { backend: "node", root: dir, onDisk: async (p) => readFileSync(`${dir}/${p}`, "utf8") },
    ],
    s3: await s3Target("vitest"),
    log: () => {},
  });
  h.sleep();
});
