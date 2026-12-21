// What the build's host-run test application runs (statewalker/statewalker-root#882): the build
// fragment, the stand-in builder (../stand-in.ts) and what they require, as the test application
// of ../app-catalog.ts has them, and system.jobs, where the build's job is followed; here from the
// packages' dist/ (node runs this folder's scripts).

import type { Application } from "@statewalker/core.kernel";
import { newCatalog, withServer } from "@statewalker/core.kernel";
import build from "@statewalker/fragment.build";
import buildRuntime from "@statewalker/fragment.build";
import buildPackage from "@statewalker/fragment.build/package.json" with { type: "json" };
import { server as buildServer } from "@statewalker/fragment.build/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import upper from "../stand-in.ts";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
// the build's halves are built apart: its runtime half, its server part, its version
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });

/** The runtime the scenario creates. */
export const RT = "alice/build";

export const onHostsApp: Application = {
  id: "org.statewalker.build.on-hosts",
  version: "1.0.0",
  title: "Build on hosts (tests)",
  fragments: [l10n.id, workbench.id, files.id, jobs.id, build.id, upper.id],
  hosting: { crossOriginIsolated: true },
};

export const catalog = newCatalog([onHostsApp], [l10n, workbench, files, jobs, build, upper]);
