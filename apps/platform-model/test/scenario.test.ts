// The scenario on the in-process host: SqliteFilesApi on stand-in Durable Object storage, and a
// project in a temporary directory through the node backend; every call through the edge.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { s3Target } from "../scripts/s3-target.ts";
import { scenario, viaFetch } from "../scripts/scenario.ts";
import "../src/hosts/node-backends.ts";
import { localHost } from "../src/hosts/local-host.ts";

test("the scenario, in process", async () => {
  const h = localHost(catalog, { debug: true });
  const api = viaFetch(h.fetch); // through the edge, as on the Worker hosts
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
