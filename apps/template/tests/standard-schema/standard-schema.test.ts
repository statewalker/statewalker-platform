// The Standard Schema scenario (scenario.ts) on the in-process host, every call through the edge,
// as on the Worker hosts (run.ts runs it on workerd and Cloudflare).

import { localHost } from "@statewalker/core.host.node";
import { devLogin, viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { test } from "vitest";
import { catalog } from "./catalog.ts";
import { standardSchemaScenario } from "./scenario.ts";

test("Valibot and s.* schemas, for commands and stored state, in process", async () => {
  const h = localHost(catalog);
  await standardSchemaScenario(
    { api: viaFetch(h.fetch, devLogin(h.fetch)), restart: async () => h.sleep() },
    () => {},
  );
  await h.close();
}, 60_000);
