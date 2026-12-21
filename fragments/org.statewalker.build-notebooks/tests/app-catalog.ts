// The client modules builder's test application as a catalog's parts, host-free
// (statewalker/statewalker-root#859): this fragment and what it requires (org.statewalker.build,
// which runs it; system.files for the projects; system.l10n, system.workbench). The Node host
// runs it (`tests/app.ts`), and workerd (`tests/hosts/entry-workerd.ts`).

import type { AnyFragment, Application } from "@statewalker/core.kernel";
import { withServer } from "@statewalker/core.kernel";
import build from "@statewalker/fragment.build";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import modules from "../src/index.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

export const notebooksTestApp: Application = {
  id: "org.statewalker.build-notebooks.tests",
  version: "1.0.0",
  title: "Client modules (tests)",
  fragments: [l10n.id, workbench.id, files.id, build.id, modules.id],
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, build, modules];
