// The template's part of the scenario on the in-process host (scripts/scenario.ts), every call
// through the edge, as on the Worker hosts.

import { localHost } from "@statewalker/core.host.node";
import { devLogin, userOf, viaFetch } from "@statewalker/devkit.app-shell.node/hosts";
import { test } from "vitest";
import { catalog } from "../catalog.ts";
import { templateScenario } from "../scripts/scenario.ts";

test("the template's scenario, in process", async () => {
  const h = localHost(catalog, { debug: true });
  const login = devLogin(h.fetch);
  await templateScenario(
    {
      api: viaFetch(h.fetch, login),
      connect: async (name, kind) => h.connectWith(await login(userOf(name)), name, kind),
      restart: async () => h.sleep(),
    },
    () => {},
  );
  await h.close();
}, 60_000);
