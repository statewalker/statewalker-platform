// The client modules builder's test application as a catalog's parts, host-free
// (statewalker/statewalker-root#859): this fragment and what it requires (org.statewalker.build,
// which runs it; system.files for the projects; system.l10n, system.workbench). The Node host
// runs it (`tests/app.ts`), and workerd (`tests/hosts/entry-workerd.ts`).

import { type AnyFragment, type Application, withServer } from "@statewalker/core.kernel";
import buildRuntime from "@statewalker/fragment.build";
import buildPackage from "@statewalker/fragment.build/package.json" with { type: "json" };
import { server as buildServer } from "@statewalker/fragment.build/server";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import pkg from "../package.json" with { type: "json" };
import runtimeHalf from "../src/index.js";
import { server } from "../src/server.js";

// the builders' halves are built apart: each runtime half, its server part, its version
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });
const modules = withServer(runtimeHalf, server, { version: pkg.version });

export const notebooksTestApp: Application = {
  id: "org.statewalker.build-notebooks.tests",
  version: "1.0.0",
  title: "Client modules (tests)",
  fragments: [l10n.id, workbench.id, files.id, build.id, modules.id],
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, build, modules];
