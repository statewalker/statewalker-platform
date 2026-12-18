// The runtime configuration's mounts and declared projects (statewalker-root#857, ADR
// projects-natures-builders-and-history 2, 6): `mounts` are where storages attach, `projects`
// declares projects by their folders' URIs. For one release the old shape still reads: `create`'s
// `projects` of mount declarations, and a format-1 document (its `projects` the mounts, a mount's
// own `projects` declarations under its root), migrated to format 2.

import { type Application, defineFragment, newCatalog } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const none = defineFragment({ id: "org.example.none", version: "1.0.0" });
const app: Application = { id: "org.example.app.none", version: "1.0.0", fragments: [none.id] };
const RT = "alice/rt";

const setup = async (options: object) => {
  const h = localHost(newCatalog([app], [none]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id, ...options });
  return (await h.api("runtime", RT, "describe")) as {
    formatVersion: number;
    mounts: unknown[];
    projects: unknown[];
  };
};

test("a runtime has mounts and declared projects", async () => {
  const d = await setup({
    mounts: ["notes", { name: "disk", mountPoint: "d" }],
    projects: [{ path: "resource://notes/site", name: "Site", natures: ["web"] }],
  });
  expect(d.formatVersion).toBe(2);
  expect(d.mounts).toEqual(["notes", { name: "disk", mountPoint: "d" }]);
  expect(d.projects).toEqual([{ path: "resource://notes/site", name: "Site", natures: ["web"] }]);
});

test("one release: create's `projects` of mount declarations are its mounts", async () => {
  const d = await setup({ projects: ["notes", { name: "disk", mountPoint: "d" }] });
  expect(d.mounts).toEqual(["notes", { name: "disk", mountPoint: "d" }]);
  expect(d.projects).toEqual([]);
  expect((await setup({})).mounts).toEqual(["notes"]);
});

test("a format-1 document migrates: its projects are mounts, their declarations top-level projects", async () => {
  const h = localHost(newCatalog([app], [none]));
  await h.api("runtime", RT, "importRuntime", {
    id: RT,
    owner: "alice",
    bundle: {
      formatVersion: 1,
      application: { id: app.id, version: "1.0.0" },
      overlay: { add: [], exclude: [] },
      projects: [
        "notes",
        {
          name: "disk",
          mountPoint: "cloud/d",
          projects: [{ path: "", name: "Disk" }, { path: "/site/" }],
        },
      ],
      settings: { workspace: {}, project: {} },
    },
  });
  const d = (await h.api("runtime", RT, "describe")) as Record<string, unknown>;
  expect(d.formatVersion).toBe(2);
  expect(d.mounts).toEqual(["notes", { name: "disk", mountPoint: "cloud/d" }]);
  expect(d.projects).toEqual([
    { path: "resource://cloud/d", name: "Disk" },
    { path: "resource://cloud/d/site" },
  ]);
  const exported = (await h.api("runtime", RT, "exportRuntime")) as Record<string, unknown>;
  expect(exported).toMatchObject({ formatVersion: 2, mounts: d.mounts, projects: d.projects });
});
