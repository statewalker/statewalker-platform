// The build fragment's test application as a catalog's parts, host-free (statewalker/statewalker-
// root#859): this fragment, a stand-in builder (`tests/stand-in.ts`) and what they require
// (system.files for the projects, system.l10n, system.workbench for the notifications), and
// system.jobs, where builds show as jobs (statewalker/statewalker-root#882). The Node host runs
// it (`tests/app.ts`), and workerd (`tests/hosts/entry-workerd.ts`). It declares the hosting need
// the builders bring: a cross-origin isolated page.

import type { AnyFragment, Application } from "@statewalker/core.kernel";
import files from "@statewalker/system.files";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import build from "../src/index.js";
import upper from "./stand-in.js";

export const buildTestApp: Application = {
  id: "org.statewalker.build.tests",
  version: "1.0.0",
  title: "Build (tests)",
  fragments: [l10n.id, workbench.id, files.id, jobs.id, build.id, upper.id],
  hosting: { crossOriginIsolated: true },
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, jobs, build, upper];
