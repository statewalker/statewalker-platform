// Big files on the Node host, CellB in this process (statewalker/statewalker-root#1368): CellB's R2
// in the host's data folder. What they have to do is tests/fixtures/big-files-checks.ts.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localHost } from "@statewalker/core.host.node";
import { afterAll, beforeAll } from "vitest";
import { bigFilesApp, catalog, doing } from "./fixtures/big-files-catalog.js";
import { bigFilesChecks } from "./fixtures/big-files-checks.js";

const data = mkdtempSync(join(tmpdir(), "big-files-node-"));
let host: ReturnType<typeof localHost>;
const nameOf = (user: string) => `${user}/big`;
beforeAll(async () => {
  host = localHost(catalog, { data });
  for (const owner of ["alice", "bob"])
    await host.api("runtime", nameOf(owner), "create", {
      id: nameOf(owner),
      owner,
      application: bigFilesApp.id,
    });
});
afterAll(async () => {
  await host.close();
  rmSync(data, { recursive: true, force: true });
});

bigFilesChecks(() => ({
  run: (user, fragment, op, ...args) =>
    host.api("runtime", nameOf(user), "run", doing(fragment).id, { op, args }),
  restart: async () => {
    await host.close();
    host = localHost(catalog, { data });
  },
}));
