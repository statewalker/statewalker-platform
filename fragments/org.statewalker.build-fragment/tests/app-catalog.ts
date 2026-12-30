// The fragment builder's test application as a catalog's parts, host-free
// (statewalker/statewalker-root#1102): this fragment and what it requires (org.statewalker.build,
// which runs it; system.fragments, which keeps the builds; system.files for the projects;
// org.statewalker.git for their commits; system.l10n, system.workbench). The Node host
// runs it (`tests/app.ts`), and workerd (`tests/hosts/entry-workerd.ts`).

import { type AnyFragment, type Application, withServer } from "@statewalker/core.sdk";
import buildRuntime from "@statewalker/fragment.build";
import buildPackage from "@statewalker/fragment.build/package.json" with { type: "json" };
import { server as buildServer } from "@statewalker/fragment.build/server";
import gitRuntime from "@statewalker/fragment.git";
import { server as gitServer } from "@statewalker/fragment.git/server";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import fragmentsRuntime from "@statewalker/system.fragments";
import { server as fragmentsServer } from "@statewalker/system.fragments/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import pkg from "../package.json" with { type: "json" };
import runtimeHalf from "../src/index.js";
import { server } from "../src/server.js";

// the builders' halves are built apart: each runtime half, its server part, its version
const build = withServer(buildRuntime, buildServer, { version: buildPackage.version });
const builder = withServer(runtimeHalf, server, { version: pkg.version });

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
const fragments = withServer(fragmentsRuntime, fragmentsServer);
const git = withServer(gitRuntime, gitServer);

export const builderTestApp: Application = {
  id: "org.statewalker.build-fragment.tests",
  version: "1.0.0",
  title: "Fragment builder (tests)",
  fragments: [l10n.id, workbench.id, files.id, fragments.id, git.id, build.id, builder.id],
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, fragments, git, build, builder];
