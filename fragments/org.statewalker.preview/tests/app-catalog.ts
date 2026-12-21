// The previewer's test application as a catalog's parts, host-free (statewalker/statewalker-
// root#859): this fragment, a builder whose output it previews (org.statewalker.build-modules, run
// by org.statewalker.build) and what they require (system.files, system.l10n, system.workbench).
// The Node host runs it (`tests/app.ts`), and workerd (`tests/hosts/entry-workerd.ts`). It
// declares the hosting need the builders bring: a cross-origin isolated page.

import { type AnyFragment, type Application, withServer } from "@statewalker/core.kernel";
import build from "@statewalker/fragment.build";
import modules from "@statewalker/fragment.build-modules";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import preview from "../src/index.js";

// system.files' halves are built apart: its runtime half and its server part, paired
const files = withServer(filesRuntime, filesServer);

export const previewTestApp: Application = {
  id: "org.statewalker.preview.tests",
  version: "1.0.0",
  title: "Preview (tests)",
  fragments: [l10n.id, workbench.id, files.id, build.id, modules.id, preview.id],
  hosting: { crossOriginIsolated: true },
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, build, modules, preview];
