// The user's mounts and secrets: a mount of a storage outside the runtime is stored in the user's
// profile and appears in every runtime of theirs; an S3 key is in their vault, sealed and unsealed
// by a page holding the password (the vault agent on the page's storage connection), and only a
// reference is stored with the mount.

import { USER_MOUNTS } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { localHost } from "@statewalker/core.host.node";
import { Vault } from "@statewalker/core.sdk";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { viaFetch } from "@statewalker/devkit.app.node/hosts";
import { EditMount, Mount, Unmount } from "@statewalker/system.files/api";
import { AddConnection, EditConnection, RemoveConnection } from "@statewalker/system.s3/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";
import "../src/hosts/backends.ts"; // S3, as the application's own hosts have it

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

const APP = "org.statewalker.app.files";

function host() {
  const h = localHost(catalog);
  // through the edge, signed in as the runtime's owner: user mounts and the vault are their
  // profile, written only under their token
  const api = viaFetch(h.fetch);
  const run = (rt: string, command: { id: string }, args: object) =>
    api("runtime", rt, "run", command.id, args) as Promise<Json>;
  const create = (id: string, owner: string) =>
    h.api("runtime", id, "create", { id, owner, application: APP });
  const projects = async (rt: string) =>
    ((await h.api("runtime", rt, "describe")) as Json).mounts.map((p: Json) =>
      typeof p === "string" ? p : p.name,
    );
  /** A page of `rt` holding the user's vault, its password `password`. */
  const page = (rt: string, password = "correct horse") => {
    const port = h.connect(rt, "storage");
    servePageFiles(
      port as never,
      async () => new MemFilesApi(),
      vaultAgent(async () => password),
    );
    return port as MessagePort;
  };
  const fill = (rt: string, value: unknown) =>
    h.api("runtime", rt, "call", `workspace://${rt}`, Vault.id, "fill", [value]);
  return { h, run, create, projects, page, fill };
}

test("a mount is the user's: every runtime of theirs has it, another user's has not", async () => {
  const { h, run, create, projects } = host();
  await create("alice/a", "alice");
  await create("alice/b", "alice");
  await create("bob/c", "bob");
  await run("alice/a", Mount, { name: "shared", backend: "page-opfs", root: "shared" });
  await run("alice/a", Mount, { name: "scratch", backend: "sqlite" }); // the runtime's own

  // stored in alice's profile, the runtime's own database storage not
  const stored = (await h.api("profile", "alice", "getSetting", USER_MOUNTS)) as Json[];
  expect(stored.map((m) => m.name)).toEqual(["shared"]);
  expect(await projects("alice/a")).toEqual(["notes", "scratch", "shared"]);
  expect(await projects("alice/b")).toEqual(["notes", "shared"]);
  expect(await projects("bob/c")).toEqual(["notes"]);

  // moved in one runtime, unmounted in another: each of alice's runtimes reads it on its wake
  await run("alice/b", EditMount, { name: "shared", mountPoint: "browser" });
  h.sleep();
  const a = ((await h.api("runtime", "alice/a", "describe")) as Json).mounts;
  expect(a.find((p: Json) => p.name === "shared")).toMatchObject({ mountPoint: "browser" });
  await run("alice/a", Unmount, { name: "shared", confirm: false });
  expect(await h.api("profile", "alice", "getSetting", USER_MOUNTS)).toBeUndefined();
  h.sleep();
  expect(await projects("alice/b")).toEqual(["notes"]);
  h.sleep();
}, 60_000);

test("an S3 key is in the user's vault: sealed by a page, never stored in clear", async () => {
  const { h, run, create, page, fill } = host();
  const F = "alice/files";
  await create(F, "alice");
  const connection = {
    title: "Team",
    endpoint: "http://127.0.0.1:1", // nothing answers: the mount is kept, unavailable
    bucket: "team",
    accessKeyId: "AK",
    secretAccessKey: "s3cr3t-value",
  };

  // no page to seal it: refused, nothing mounted
  await expect(run(F, AddConnection, connection)).rejects.toThrow(/vault is locked/);

  const first = page(F);
  const added = await run(F, AddConnection, connection);
  expect(added).toMatchObject({ project: "s3-team", status: { ok: false } });
  const KEY = "system.s3/s3-team.secret-access-key";
  const [mount] = (await h.api("profile", "alice", "getSetting", USER_MOUNTS)) as Json[];
  expect(mount.files.s3.secretAccessKey).toBe(`vault:${KEY}`);
  expect(await h.api("profile", "alice", "vaultKeys")).toEqual([KEY]);
  expect(await fill(F, { key: `vault:${KEY}` })).toEqual({ key: "s3cr3t-value" });
  // in clear nowhere on disk: not the profile, not the runtime, not the files instance that used it
  for (const [kind, name] of [
    ["profile", "alice"],
    ["runtime", F],
    ["fragment", `${F}/system.files`],
  ] as const)
    expect(JSON.stringify(await h.api(kind, name, "dump")), kind).not.toContain("s3cr3t-value");

  // after a sleep the runtime holds no secret: with no page it is locked; a page unseals it
  first.close();
  h.sleep();
  await expect(fill(F, `vault:${KEY}`)).rejects.toThrow(/vault is locked/);
  const wrong = page(F, "wrong");
  await expect(fill(F, `vault:${KEY}`)).rejects.toThrow();
  wrong.close();
  h.sleep();
  page(F);
  expect(await fill(F, `vault:${KEY}`)).toBe("s3cr3t-value");

  // removed: unmounted, its key gone from the vault
  expect(await run(F, RemoveConnection, { id: "team", confirm: false })).toEqual({
    removed: true,
  });
  expect(await h.api("profile", "alice", "vaultKeys")).toEqual([]);
  expect(await h.api("profile", "alice", "getSetting", USER_MOUNTS)).toBeUndefined();
  h.sleep();
}, 60_000);

test("an S3 storage edited without its form stays where it is mounted; a taken id is said to be taken", async () => {
  const { h, run, create, page } = host();
  await create("alice/a", "alice");
  page("alice/a");
  const s3 = {
    ...{ endpoint: "http://127.0.0.1:1", bucket: "b", accessKeyId: "k", secretAccessKey: "s" },
  };
  await run("alice/a", AddConnection, { ...s3, id: "team" });
  await run("alice/a", EditMount, { name: "s3-team", mountPoint: "notes/team" });
  await run("alice/a", EditConnection, { id: "team", ask: false, region: "eu-west-1" });
  const stored = (await h.api("profile", "alice", "getSetting", USER_MOUNTS)) as Json[];
  expect(stored.find((m) => m.name === "s3-team")).toMatchObject({
    mountPoint: "notes/team",
    files: { s3: { region: "eu-west-1" } },
  });
  await expect(run("alice/a", AddConnection, { id: "team" })).rejects.toThrow(/team/);
});
