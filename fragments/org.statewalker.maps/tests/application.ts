// The fragment's test application: a person's project with maps in it, and its commands run as anybody.

import "@statewalker/core.host.node/backends";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import geoLayers from "@statewalker/fragment.geo-layers";
import { server as geoLayersServer } from "@statewalker/fragment.geo-layers/server";
import baseMaps from "@statewalker/fragment.map-archives";
import { server as baseMapsServer } from "@statewalker/fragment.map-archives/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import * as api from "../src/api.js";
import maps from "../src/index.js";
import texts from "../src/l10n/index.js";

/** `more`: the fragments of the application beside those that maps need. */
export async function application(more: Parameters<typeof testApplication>[0] = []) {
  const app = await testApplication(
    [
      l10n,
      workbench,
      jobs,
      withServer(filesRuntime, filesServer),
      withServer(baseMaps, baseMapsServer),
      withServer(geoLayers, geoLayersServer),
      maps,
      texts,
      ...more,
    ],
    { owner: "alice" },
  );
  return {
    app,
    run: commandsOf(app, api),
    as: (user: string) =>
      commandsOf({ run: (token, args) => app.runAs(user, token, args) } as typeof app, api),
  };
}
