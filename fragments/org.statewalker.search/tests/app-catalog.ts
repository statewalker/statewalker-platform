// The search fragment's test application (statewalker/statewalker-root#862): a minimal
// application of this fragment and what it requires (system.files for the projects' storages and
// the change stream, system.l10n, system.workbench which system.files requires). Host-free: the
// Node host (tests/app.ts) and the Worker on workerd (tests/hosts/entry-workerd.ts) run it.

import { type AnyFragment, type Application, withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import searchRuntime from "../src/index.js";
import { server as searchServer } from "../src/server.js";

// the fragments' halves are built apart: each runtime half paired with its server part
const files = withServer(filesRuntime, filesServer);
const search = withServer(searchRuntime, searchServer);

export const searchTestApp: Application = {
  id: "org.statewalker.search.tests",
  version: "1.0.0",
  title: "Search (tests)",
  fragments: [l10n.id, workbench.id, files.id, search.id],
};

export const fragments: AnyFragment[] = [l10n, workbench, files, search];
