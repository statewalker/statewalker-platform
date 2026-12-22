// The storages the Mounts dialog offers for a new mount. The page preselects the first, and only the
// database works without a folder, so it leads whatever order the host registered its storages in
// (a host's own register before the runtime's `sqlite`: statewalker-platform#576).
import { expect, it } from "vitest";
import { mountBackends } from "../src/views.js";

it("offers the database first, whatever order the host registered its storages in", () => {
  expect(mountBackends(["node", "sqlite", "s3"])).toEqual(["sqlite", "node"]);
  expect(mountBackends(["opfs", "local", "sqlite"])).toEqual(["sqlite", "opfs"]);
});

it("offers only the storages the host has", () => {
  expect(mountBackends(["sqlite"])).toEqual(["sqlite"]);
});
