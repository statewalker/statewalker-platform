// The wiki's test application for its background re-index (statewalker-platform#323,
// statewalker/statewalker-root#883): the fragment, the search fragment that keeps its index,
// system.files (the projects' storages and the change stream), system.jobs (its jobs for people),
// and what they require (system.l10n, system.workbench). Host-free: the Node host (tests/app.ts)
// and the Worker on every host (tests/hosts/) run it.

import type { AnyFragment, Application } from "@statewalker/core.kernel";
import search from "@statewalker/fragment.search";
import files from "@statewalker/system.files";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import wiki from "../src/index.js";

export const wikiTestApp: Application = {
  id: "org.statewalker.wiki.tests",
  version: "1.0.0",
  title: "Wiki (tests)",
  fragments: [l10n.id, workbench.id, files.id, jobs.id, search.id, wiki.id],
};

export const fragments: AnyFragment[] = [l10n, workbench, files, jobs, search, wiki];
