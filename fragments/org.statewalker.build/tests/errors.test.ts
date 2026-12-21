// The build commands' failures as a caller reads them (statewalker/statewalker-root#1011, the ADR
// fragment-declaration-api): a project they do not see, or that does not exist, is the declared
// `not-found`, told in the interface language from the fragment's `error.not-found` (here its
// sidecar's French); a project name over the schema's limit is refused before the command runs.

import { fragmentPackage, testApplication, testApplication } from "@statewalker/core.host.node/testing";
import { withServer } from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { Build, BuildStatus, CleanBuild, ListProblems, MAX_PROJECT } from "../src/api.js";
import sidecar from "../src/l10n/index.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
// its halves paired, as the host pairs them (its runtime half, `./server`, its version)
const build = await fragmentPackage(new URL("..", import.meta.url));

test("a project no one has is `not-found`, with its name, in the interface language", async () => {
  const app = await testApplication([l10n, workbench, files, build, sidecar], {
    owner: "alice",
    settings: { "system.l10n/locale": "fr" },
  });
  for (const token of [Build, CleanBuild])
    await expect(app.run(token, { project: "nowhere" })).rejects.toMatchObject({
      code: "not-found",
      data: { project: "nowhere" },
      message: "Aucun projet « nowhere »",
    });
  for (const token of [BuildStatus, ListProblems])
    await expect(app.run(token, { project: "nowhere" })).rejects.toMatchObject({
      code: "not-found",
    });
  // none named: every project the caller sees, here none
  expect(await app.run(BuildStatus, {})).toEqual({ builds: [] });
  await expect(app.run(Build, { project: "x".repeat(MAX_PROJECT + 1) })).rejects.toMatchObject({
    code: "invalid-input",
  });
}, 60_000);
