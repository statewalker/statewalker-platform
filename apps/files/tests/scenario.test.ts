// The files application's part of the scenario on the in-process host (scripts/scenario.ts): an S3
// bucket as a project, when an S3 endpoint answers (S3_TEST_ENDPOINT, or a local RustFS); every
// call through the edge.

import "@statewalker/core.host.node/backends";
import "../src/hosts/backends.ts";
import { localHost } from "@statewalker/core.host.node";
import { devLogin, s3Target, userOf, viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { test } from "vitest";
import { catalog } from "../catalog.ts";
import { filesScenario } from "../scripts/scenario.ts";

test("the files application's scenario, in process", async () => {
  const h = localHost(catalog, { debug: true });
  const login = devLogin(h.fetch);
  await filesScenario(
    {
      api: viaFetch(h.fetch, login), // through the edge, as on the Worker hosts
      connect: async (name, kind) => h.connectWith(await login(userOf(name)), name, kind),
      restart: async () => h.sleep(),
      s3: await s3Target("vitest"),
    },
    () => {},
  );
  h.sleep();
});
