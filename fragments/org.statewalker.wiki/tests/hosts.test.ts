// The wiki's host scenario (tests/hosts/scenario.ts) on the in-process host, every call through
// the edge, as on the Worker hosts; `node tests/hosts/run.ts <host>` runs it on the others.

import { localHost } from "@statewalker/core.host.node";
import { devLogin, viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { test } from "vitest";
import { catalog } from "./hosts/catalog.ts";
import { wikiScenario } from "./hosts/scenario.ts";

test("the wiki's host scenario, in process", async () => {
  const h = localHost(catalog);
  const login = devLogin(h.fetch);
  await wikiScenario(
    {
      api: viaFetch(h.fetch, login),
      restart: async () => h.sleep(),
      edge: { fetch: h.fetch, login },
    },
    () => {},
  );
  await h.close();
}, 120_000);
