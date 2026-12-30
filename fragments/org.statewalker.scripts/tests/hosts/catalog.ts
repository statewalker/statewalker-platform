// What the scripts' host-run test application runs: this fragment and what it requires, from the
// packages' dist/ (node runs this folder's scripts).

import { type Application, newCatalog, withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import { server as buildServer } from "@statewalker/fragment.build/server";
import scriptsRuntime from "@statewalker/fragment.scripts";
import { server as scriptsServer } from "@statewalker/fragment.scripts/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";

const files = withServer(filesRuntime, filesServer);
const build = withServer(buildRuntime, buildServer);
const scripts = withServer(scriptsRuntime, scriptsServer);
const fragments = [l10n, workbench, files, build, scripts];

/** The runtime the scenario creates. */
export const RT = "alice/scripts";

export const scriptsApp: Application = {
  id: "org.statewalker.scripts.on-hosts",
  version: "1.0.0",
  title: "Scripts on hosts (tests)",
  fragments: fragments.map((f) => f.id),
  hosting: { crossOriginIsolated: true },
};

export const catalog = newCatalog([scriptsApp], fragments);
