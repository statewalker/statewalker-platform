// The code studio on a host that installs fragments while it runs, for the tests.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FACET_SPECIFIER } from "@statewalker/core.host.workerd";
import { appBuilder, buildSharedModules, RELEASE_SPECIFIERS } from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "../catalog.ts";
import { fragmentFolder } from "../scripts/build.ts";

const root = new URL("./installs/", import.meta.url).pathname;
/** The platform modules this host shares with installed fragments. */
const SPECIFIERS = ["@statewalker/system.l10n/api", "@statewalker/system.jobs/api"];
export const SHARED = [...RELEASE_SPECIFIERS, ...SPECIFIERS];

export const installsApp: HostApp = {
  root,
  name: "code-studio-installs",
  catalog,
  ...appBuilder({
    root,
    catalog,
    fragmentFolder,
    runtimeRelease: { catalog: `${root}catalog.ts`, specifiers: SPECIFIERS },
  }),
};

/** Builds the platform modules that installed code is given. */
export async function prepareInstalls() {
  const shared = await buildSharedModules([FACET_SPECIFIER, ...SHARED], { from: root });
  mkdirSync(join(root, "workerd"), { recursive: true });
  writeFileSync(join(root, "workerd", "shared-modules.json"), JSON.stringify(shared));
}
