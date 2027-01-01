// What the Workers' host-run test application runs: this fragment and what it requires, from the
// packages' dist/ (node runs this folder's scripts).

import { type Application, newCatalog, withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import bundleRuntime from "@statewalker/fragment.build-bundle";
import { server as bundleServer } from "@statewalker/fragment.build-bundle/server";
import preview from "@statewalker/fragment.preview";
import workersRuntime from "@statewalker/fragment.workers";
import { server as workersServer } from "@statewalker/fragment.workers/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const files = withServer(filesRuntime, filesServer);
const build = withServer(buildRuntime, buildServer);
const bundle = withServer(bundleRuntime, bundleServer);
const workers = withServer(workersRuntime, workersServer);
const fragments = [l10n, workbench, files, build, bundle, preview, workers];

/** The runtime the scenario creates. */
export const RT = "alice/workers";

export const workersApp: Application = {
  id: "org.statewalker.workers.on-hosts",
  version: "1.0.0",
  title: "Workers on hosts (tests)",
  fragments: fragments.map((f) => f.id),
  hosting: { crossOriginIsolated: true },
};

export const catalog = newCatalog([workersApp], fragments);
