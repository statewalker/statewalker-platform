// The runtime configuration's mounts and declared projects (statewalker-root#857, ADR
// projects-natures-builders-and-history 2, 6): `mounts` are where storages attach, `projects`
// declares projects by their folders' URIs. For one release the old shape still reads: `create`'s
// `projects` of mount declarations, and a format-1 document (its `projects` the mounts, a mount's
// own `projects` declarations under its root), migrated to format 2.

import {
  type Application,
  type Ctx,
  command,
  commandToken,
  defineFragment,
  type FilesSpec,
  newCatalog,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const Move = commandToken("org.example.none/move", {
  title: "Move",
  input: s.json<{ name: string; mountPoint: string }>({ type: "object" }),
  output: s.json<null>({}),
});
const none = defineFragment({
  id: "org.example.none",
  contributes: [
    command(Move, async ({ runtime }, { name, mountPoint }) => {
      await runtime.updateMount(name, { mountPoint });
      return null;
    }),
  ],
});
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

test("a mount's secret in clear is refused, on export and on an import of either format", async () => {
  const leaky = { name: "s3", files: { backend: "sqlite", secretAccessKey: "PLAIN" } };
  const h = localHost(newCatalog([app], [none]));
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts: ["notes", leaky],
  });
  await expect(h.api("runtime", RT, "exportRuntime")).rejects.toThrow(
    /secret in clear at "mounts\.1\.files\.secretAccessKey"/,
  );
  const bundle = {
    application: { id: app.id, version: "1.0.0" },
    overlay: { add: [], exclude: [] },
    settings: { workspace: {} },
  };
  await expect(
    h.api("runtime", "alice/a", "importRuntime", {
      id: "alice/a",
      owner: "alice",
      bundle: { ...bundle, formatVersion: 2, mounts: [leaky], projects: [] },
    }),
  ).rejects.toThrow(/secret in clear/);
  await expect(
    h.api("runtime", "alice/b", "importRuntime", {
      id: "alice/b",
      owner: "alice",
      bundle: { ...bundle, formatVersion: 1, projects: [leaky] },
    }),
  ).rejects.toThrow(/secret in clear/);
});

test("a mount moved takes its declared projects along", async () => {
  const h = localHost(newCatalog([app], [none]));
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts: ["notes"],
    projects: [{ path: "resource://notes/site", name: "Site" }, { path: "resource://notes" }],
  });
  await h.api("runtime", RT, "run", Move.id, { name: "notes", mountPoint: "n2" });
  const d = (await h.api("runtime", RT, "describe")) as { projects: unknown[] };
  expect(d.projects).toEqual([
    { path: "resource://n2/site", name: "Site" },
    { path: "resource://n2" },
  ]);
});

test("a mount moved leaves the projects of a mount nested under it alone", async () => {
  const h = localHost(newCatalog([app], [none]));
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts: [{ name: "cloud" }, { name: "team", mountPoint: "cloud/team" }],
    projects: [{ path: "resource://cloud/team/site" }, { path: "resource://cloud/own" }],
  });
  await h.api("runtime", RT, "run", Move.id, { name: "cloud", mountPoint: "archive" });
  const d = (await h.api("runtime", RT, "describe")) as { projects: unknown[] };
  expect(d.projects).toEqual([
    { path: "resource://cloud/team/site" },
    { path: "resource://archive/own" },
  ]);
});

test("a mount moved leaves the path rules of a mount nested under it alone (#351)", async () => {
  const h = localHost(newCatalog([app], [none]));
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts: [{ name: "cloud" }, { name: "team", mountPoint: "cloud/team" }],
  });
  await h.api("runtime", RT, "setRules", [
    { path: "resource://cloud/team/private", mode: "hidden", user: "bob" },
    { path: "resource://cloud/own", mode: "read", user: "bob" },
    // a name an address reads otherwise stays the same name
    { path: "resource://cloud/a %231", mode: "hidden", user: "bob" },
  ]);
  await h.api("runtime", RT, "run", Move.id, { name: "cloud", mountPoint: "archive" });
  const d = (await h.api("runtime", RT, "describe")) as { rules: unknown[] };
  expect(d.rules).toEqual([
    { path: "resource://cloud/team/private", mode: "hidden", user: "bob" },
    { path: "resource://archive/own", mode: "read", user: "bob" },
    { path: "resource://archive/a %231", mode: "hidden", user: "bob" },
  ]);
});

test("a mount's storage is changed in place; one kept by the runtime does not become the user's", async () => {
  const Files = commandToken("org.example.none/files", {
    title: "Files",
    input: s.json<{ name: string; files: FilesSpec }>({ type: "object" }),
    output: s.json<null>({}),
  });
  const more = defineFragment({
    id: "org.example.none",
    contributes: [
      command(Files, async ({ runtime }, { name, files }) => {
        await runtime.updateMount(name, { files });
        return null;
      }),
    ],
  });
  const h = localHost(newCatalog([app], [more]));
  const mounts = ["notes", { name: "tmp", files: { backend: "memory", root: "a" } }];
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id, mounts });
  const change = (name: string, files: FilesSpec) =>
    h.api("runtime", RT, "run", Files.id, { name, files });
  await change("tmp", { backend: "memory", root: "b" });
  await expect(change("notes", { backend: "node", root: "/x" })).rejects.toThrow();
  const { mounts: after } = (await h.api("runtime", RT, "describe")) as { mounts: unknown[] };
  expect(after).toEqual(["notes", { name: "tmp", files: { backend: "memory", root: "b" } }]);
});

test("a mount whose files a fragment keeps is the runtime's own, on any backend, and no caller's to declare", async () => {
  const release = {
    name: "release",
    ofRuntime: true as const,
    files: { backend: "node", root: "/x" },
  };
  const Add = commandToken("org.example.none/add", {
    title: "Add",
    input: s.json<{ own: boolean }>({ type: "object" }),
    output: s.json<null>({}),
  });
  let own: Ctx["runtime"] | undefined;
  const keeper = defineFragment({
    id: "org.example.none",
    start: ({ runtime }) => {
      own = runtime;
    },
    contributes: [
      command(Add, async (ctx, input) => {
        await (input.own ? own : ctx.runtime)?.addMount(release);
        return null;
      }),
    ],
  });
  const h = localHost(newCatalog([app], [keeper]));
  const mounts = ["notes"];
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id, mounts });
  const add = (own: boolean) => h.api("runtime", RT, "run", Add.id, { own }, "alice");
  await expect(add(false)).rejects.toThrow("Only the runtime itself");
  await add(true);
  // in its configuration, so in its export; not in the owner's profile, which other runtimes share
  const exported = (await h.api("runtime", RT, "exportRuntime")) as { mounts: unknown[] };
  expect(exported.mounts).toEqual(["notes", release]);
  const second = "alice/second";
  await h.api("runtime", second, "create", {
    id: second,
    owner: "alice",
    application: app.id,
    mounts,
  });
  const other = (await h.api("runtime", second, "describe")) as { mounts: unknown[] };
  expect(other.mounts).toEqual(["notes"]);
});

test("mounts that several runtimes of a user change at the same time are all kept", async () => {
  const Files = commandToken("org.example.none/files", {
    title: "Files",
    input: s.json<{ add?: string; move?: string; title?: string; drop?: string }>({
      type: "object",
    }),
    output: s.json<string[]>({}),
  });
  const more = defineFragment({
    id: "org.example.none",
    contributes: [
      command(Files, async ({ runtime, workspace }, { add, move, title, drop }) => {
        if (add) await runtime.addMount({ name: add, files: { backend: "node", root: `/${add}` } });
        if (move) await runtime.updateMount(move, { mountPoint: `moved/${move}` });
        if (title) await runtime.updateMount(title, { title: "Titled" });
        if (drop) await runtime.removeMount(drop);
        return workspace.mounts().map((m) => m.mountPoint);
      }),
    ],
  });
  const h = localHost(newCatalog([app], [more]));
  const alice = await h.login("alice");
  const runtimes = ["alice/a", "alice/b", "alice/c"];
  for (const id of runtimes)
    await h.api("runtime", id, "create", { id, owner: "alice", application: app.id, mounts: [] });
  const each = (change: (n: number) => object) =>
    Promise.all(runtimes.map((id, n) => h.api("runtime", id, "run", Files.id, change(n), alice)));
  const kept = async () => {
    const mounts = (await h.api("profile", "alice", "getSetting", "runtime/mounts")) as {
      name: string;
      mountPoint?: string;
    }[];
    return mounts.map((m) => m.mountPoint ?? m.name).sort();
  };
  await each((n) => ({ add: `disk-${n}` }));
  expect(await kept()).toEqual(["disk-0", "disk-1", "disk-2"]);
  await each((n) => ({ move: `disk-${n}` }));
  expect(await kept()).toEqual(["moved/disk-0", "moved/disk-1", "moved/disk-2"]);
  // two go while another comes
  await each((n) => (n ? { drop: `disk-${n}` } : { add: "disk-3" }));
  expect(await kept()).toEqual(["disk-3", "moved/disk-0"]);
  // a runtime that changes its mounts has those the others added and removed meanwhile, too
  const [, b] = await each((n) => (n === 1 ? { add: "disk-4" } : {}));
  expect((b as string[]).sort()).toEqual(["disk-3", "disk-4", "moved/disk-0"]);
  // one changes its place, another its title: both stay
  await each((n) => [{ move: "disk-3" }, { title: "disk-3" }, {}][n] as object);
  const mounts = (await h.api("profile", "alice", "getSetting", "runtime/mounts")) as object[];
  expect(mounts).toContainEqual(
    expect.objectContaining({ name: "disk-3", mountPoint: "moved/disk-3", title: "Titled" }),
  );
  // two changes of one runtime that overlap, each way they can, while another adds one: what it
  // shows is what is kept
  const run = (id: string, change: object) => h.api("runtime", id, "run", Files.id, change, alice);
  for (let gap = 0; gap < 60; gap++) {
    await run("alice/b", { add: "x" });
    await run("alice/b", { add: "y" });
    await run("alice/a", { add: "z" });
    const first = run("alice/b", { move: "x" });
    for (let i = 0; i < gap; i++) await Promise.resolve();
    await Promise.all([first, run("alice/b", { move: "y" })]);
    expect(((await run("alice/b", {})) as string[]).sort(), `${gap} turns apart`).toEqual(
      await kept(),
    );
    for (const drop of ["x", "y", "z"]) await run("alice/b", { drop });
  }
});
