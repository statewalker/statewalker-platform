// The build fragment's test application as a catalog's parts, host-free (statewalker/statewalker-
// root#859): this fragment, a stand-in builder (`tests/stand-in.ts`) and what they require
// (system.files for the projects, system.l10n, system.workbench for the notifications). The Node
// host runs it (`tests/app.ts`), and workerd (`tests/hosts/entry-workerd.ts`). It declares the
// hosting need the builders bring: a cross-origin isolated page.

import { type AnyFragment, type Application, withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import pkg from "../package.json" with { type: "json" };
import runtimeHalf from "../src/index.js";
import { server } from "../src/server.js";
import upper from "./stand-in.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
// the build's halves are built apart: its runtime half, its server part, its version
const build = withServer(runtimeHalf, server, { version: pkg.version });

export const buildTestApp: Application = {
  id: "org.statewalker.build.tests",
  version: "1.0.0",
  title: "Build (tests)",
  fragments: [l10n.id, workbench.id, files.id, build.id, upper.id],
  hosting: { crossOriginIsolated: true },
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, build, upper];
