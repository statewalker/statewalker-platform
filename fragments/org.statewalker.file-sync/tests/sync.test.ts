// Two peers share a folder and see each other's changes (statewalker/statewalker-root#861's
// acceptance), through the commands, over HTTPeers: Alice shares a project folder with Bob's
// machine; Bob joins it into a folder of his own runtime; each one's changes reach the other by
// Bob's sync (commit, pull with a merge, push), and a change both made to one line is a conflict
// left for a person, never overwritten. Who may sync what: only the share's peer, only with its
// grant, only what its mode allows, and nothing once the share ends.

import { CommandFailure } from "@statewalker/core.sdk";
import { GetStatus } from "@statewalker/fragment.git/api";
import { afterEach, expect, test } from "vitest";
import { Join, Leave, ListSync, ServeRead, ShareProject, Sync, Unshare } from "../src/api.js";
import { type Machine, mesh } from "./app.js";

const SHARED = "resource://notes/shared";
const JOINED = "resource://notes/from-alice";
let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

async function shared(mode: "read" | "write" = "write") {
  const m = await mesh();
  stop = m.stop;
  const { alice } = m;
  await alice.write(`${SHARED}/.project/manifest.json`, JSON.stringify({ name: "Shared" }));
  await alice.write(`${SHARED}/a.md`, "# A\n\none\n");
  const { share, link } = (await alice.run(ShareProject, {
    project: SHARED,
    peer: "peer-bob",
    mode,
  })) as { share: { id: string }; link: string };
  return { ...m, share, link };
}

const sync = (who: Machine, project = JOINED) => who.run(Sync, { project });

test("Bob joins Alice's folder, and each sees the other's changes", async () => {
  const { alice, bob, link } = await shared();
  expect(link).toMatch(/^httpeers:\/\/peer-alice\/alice\/test\/[a-z0-9]+#.+/);
  const joined = await bob.run(Join, { link, project: JOINED });
  expect(joined).toMatchObject({ pulled: true, conflicts: [] });
  expect(await bob.read(`${JOINED}/a.md`)).toBe("# A\n\none\n");
  expect(await bob.read(`${JOINED}/.project/manifest.json`)).toContain("Shared");

  // Bob's change reaches Alice's folder
  await bob.write(`${JOINED}/b.md`, "from bob\n");
  const pushed = await sync(bob);
  expect(pushed).toMatchObject({ committed: true, pushed: true, conflicts: [] });
  expect(await alice.read(`${SHARED}/b.md`)).toBe("from bob\n");

  // Alice's change reaches Bob's on his next sync
  await alice.write(`${SHARED}/a.md`, "# A\n\none, by alice\n");
  await sync(bob);
  expect(await bob.read(`${JOINED}/a.md`)).toBe("# A\n\none, by alice\n");

  // both change different files at once: the sync merges them, on both sides
  await alice.write(`${SHARED}/c.md`, "alice's c\n");
  await bob.write(`${JOINED}/d.md`, "bob's d\n");
  expect(await sync(bob)).toMatchObject({ pulled: true, pushed: true, conflicts: [] });
  expect(await bob.read(`${JOINED}/c.md`)).toBe("alice's c\n");
  expect(await alice.read(`${SHARED}/d.md`)).toBe("bob's d\n");

  // the list says what is shared and joined, never the grant
  const listA = (await alice.run(ListSync)) as Record<string, unknown>;
  expect(listA).toMatchObject({
    self: "peer-alice",
    shares: [{ project: SHARED, peer: "peer-bob" }],
  });
  const listB = (await bob.run(ListSync)) as Record<string, unknown>;
  expect(listB).toMatchObject({ joined: [{ project: JOINED, peer: "peer-alice" }] });
  expect(JSON.stringify(listB)).not.toContain(link.split("#")[1]);
});

test("a line both changed is a conflict left for a person: nothing is overwritten or pushed", async () => {
  const { alice, bob, link } = await shared();
  await bob.run(Join, { link, project: JOINED });
  await alice.write(`${SHARED}/a.md`, "# A\n\nalice's line\n");
  await bob.write(`${JOINED}/a.md`, "# A\n\nbob's line\n");
  const r = (await sync(bob)) as { conflicts: string[]; pushed: boolean };
  expect(r.conflicts).toEqual(["a.md"]);
  expect(r.pushed).toBe(false);
  const text = await bob.read(`${JOINED}/a.md`);
  expect(text).toContain("alice's line");
  expect(text).toContain("bob's line");
  expect(await alice.read(`${SHARED}/a.md`)).toBe("# A\n\nalice's line\n");
  // Bob resolves it; his next sync pushes the resolution
  await bob.write(`${JOINED}/a.md`, "# A\n\nboth lines\n");
  expect(await sync(bob)).toMatchObject({ pushed: true, conflicts: [] });
  expect(await alice.read(`${SHARED}/a.md`)).toBe("# A\n\nboth lines\n");
});

test("a read share pulls, and refuses a push", async () => {
  const { alice, bob, link } = await shared("read");
  await bob.run(Join, { link, project: JOINED });
  expect(await bob.read(`${JOINED}/a.md`)).toBe("# A\n\none\n");
  await bob.write(`${JOINED}/b.md`, "from bob\n");
  await expect(sync(bob)).rejects.toThrow(/push/i);
  expect((await failure(sync(bob))).code).toBe("push-refused");
  await expect(alice.read(`${SHARED}/b.md`)).rejects.toThrow();
});

test("only the share's peer, with its grant: not another member of the mesh, not without it", async () => {
  const { bob, carol, link, links } = await shared();
  // Carol got Bob's link: her machine is not the one the grant names
  await expect(carol.run(Join, { link, project: JOINED })).rejects.toThrow();
  // Bob's grant runs nothing else on Alice's runtime
  const [url, grant] = link.split("#") as [string, string];
  const path = new URL(url.replace(/^httpeers:/, "http:")).pathname;
  const [, user, name, share] = path.split("/");
  const call = (command: string, args: object) =>
    links["peer-bob"]?.fetch(
      "peer-alice",
      new Request(`http://local/runtimes/${user}/${name}/api/run`, {
        method: "POST",
        headers: { authorization: `Bearer ${grant}` },
        body: JSON.stringify({ args: [command, args] }),
      }),
    );
  expect((await call("system.files/list", { uri: "resource://notes" }))?.status).toBe(403);
  const refs = await call(ServeRead.id, {
    share,
    method: "GET",
    path: "/info/refs",
    query: { service: "git-upload-pack" },
  });
  expect(refs?.status).toBe(200);
  // another share's id with this grant: none
  const other = await call(ServeRead.id, {
    share: "nope",
    method: "GET",
    path: "/info/refs",
    query: { service: "git-upload-pack" },
  });
  expect(other?.status).toBe(404);
  await bob.run(Join, { link, project: JOINED });
});

test("an ended share answers nothing", async () => {
  const { alice, bob, link, share } = await shared();
  await bob.run(Join, { link, project: JOINED });
  await alice.run(Unshare, { id: share.id, confirm: false });
  await bob.write(`${JOINED}/b.md`, "late\n");
  await expect(sync(bob)).rejects.toThrow();
  await expect(alice.read(`${SHARED}/b.md`)).rejects.toThrow();
});

/** What `call` failed with: its code, data and message. */
async function failure(call: Promise<unknown>) {
  const e = await call.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(e).toBeInstanceOf(CommandFailure);
  const { code, data, message } = e as CommandFailure;
  return { code, data, message };
}

test("what a caller can act on fails with a declared error: its code, data and message", async () => {
  const { alice, bob, link } = await shared();
  expect(await failure(alice.run(Unshare, { id: "nope", confirm: false }))).toEqual({
    code: "not-found",
    data: { id: "nope" },
    message: 'No share "nope"',
  });
  await bob.run(Join, { link, project: JOINED });
  expect(await failure(bob.run(Join, { link, project: JOINED }))).toEqual({
    code: "joined-already",
    data: { project: JOINED },
    message: `${JOINED.replace("resource:/", "")} is joined already`,
  });
  await bob.write("resource://notes/full/x.md", "x\n");
  expect(await failure(bob.run(Join, { link, project: "resource://notes/full" }))).toMatchObject({
    code: "not-empty",
    data: { project: "resource://notes/full" },
  });
  expect(
    await failure(bob.run(Leave, { project: "resource://notes/other", confirm: false })),
  ).toEqual({
    code: "not-joined",
    data: { project: "resource://notes/other" },
    message: "/notes/other is not joined",
  });
  expect(await failure(alice.run(Sync, { project: "resource://notes" }))).toMatchObject({
    code: "not-synced",
    message: "/notes is neither shared nor joined",
  });
  expect(await failure(alice.run(ShareProject, { project: "nope", peer: "peer-bob" }))).toEqual({
    code: "unknown-project",
    data: { project: "nope" },
    message: 'No project "nope"',
  });
  // what the input says is refused before the command runs
  expect(
    (await failure(alice.run(ShareProject, { project: SHARED, peer: "not a peer" }))).code,
  ).toBe("invalid-input");
  expect((await failure(bob.run(Join, { link: "https://x/a/b/c#g", project: "x" }))).code).toBe(
    "invalid-input",
  );
});

test("a host on no mesh shares and joins nothing: no-mesh", async () => {
  const { alice, bob, link, links } = await shared();
  links["peer-alice"] = undefined;
  links["peer-bob"] = undefined;
  expect(await failure(alice.run(ShareProject, { project: SHARED, peer: "peer-bob" }))).toEqual({
    code: "no-mesh",
    data: {},
    message: "This host is on no mesh: its host entry joins one (./host)",
  });
  expect((await failure(bob.run(Join, { link, project: JOINED }))).code).toBe("no-mesh");
});

test("only the owner shares; no command but the list is an agent's", async () => {
  const { alice } = await shared();
  await alice.call("share", "dave", "editor");
  await expect(
    alice.runAs("dave", ShareProject, { project: SHARED, peer: "peer-dave" }),
  ).rejects.toThrow();
  const tools = ((await alice.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.includes("file-sync"))).toEqual(["org_statewalker_file-sync__list"]);
});

// A git pack carries whole trees and their history: per-path rules cannot hold inside one. So a
// pull needs the whole project readable by the peer, and a push the whole project writable, and
// the paths a push brings are checked again before any ref moves.

const head = async (who: Machine, project: string) =>
  ((await who.run(GetStatus, { project })) as { head?: string }).head;

test("a folder that hides a path from the peer cannot be shared, nor pulled once a rule hides one", async () => {
  const m = await mesh();
  stop = m.stop;
  const { alice, bob } = m;
  await alice.write(`${SHARED}/a.md`, "a\n");
  await alice.write(`${SHARED}/secret/key.txt`, "k\n");
  await alice.call("setRules", [{ path: `${SHARED}/secret`, mode: "hidden" }]);
  await expect(alice.run(ShareProject, { project: SHARED, peer: "peer-bob" })).rejects.toThrow(
    /hides|may not read/,
  );
  // shared while nothing is hidden; a rule made later refuses the next pull
  await alice.call("setRules", []);
  const { link } = (await alice.run(ShareProject, { project: SHARED, peer: "peer-bob" })) as {
    link: string;
  };
  await bob.run(Join, { link, project: JOINED });
  await alice.write(`${SHARED}/secret/key.txt`, "k2\n");
  await alice.call("setRules", [{ path: `${SHARED}/secret`, mode: "hidden" }]);
  await expect(sync(bob)).rejects.toThrow();
  expect(await bob.read(`${JOINED}/secret/key.txt`)).toBe("k\n");
});

test("a push needs the whole folder writable; a pushed path the peer may not write is rejected, refs unchanged", async () => {
  const { alice, bob, link } = await shared();
  await bob.run(Join, { link, project: JOINED });
  const before = await head(alice, SHARED);
  // a read-only path that holds a file: no push at all
  await alice.write(`${SHARED}/fixed.md`, "fixed\n");
  await sync(bob);
  await alice.call("setRules", [{ path: `${SHARED}/fixed.md`, mode: "read" }]);
  await bob.write(`${JOINED}/b.md`, "b\n");
  await expect(sync(bob)).rejects.toThrow(/push/i);
  await expect(alice.read(`${SHARED}/b.md`)).rejects.toThrow();
  // a read-only path that holds nothing yet: the pushed tree's paths are checked before the refs
  await alice.call("setRules", [{ path: `${SHARED}/locked`, mode: "read" }]);
  const now = await head(alice, SHARED);
  expect(now).not.toBe(before);
  await bob.write(`${JOINED}/locked/x.md`, "x\n");
  await expect(sync(bob)).rejects.toThrow(/push was refused: refs\/heads\/main rejected/);
  expect(await head(alice, SHARED)).toBe(now);
  await expect(alice.read(`${SHARED}/locked/x.md`)).rejects.toThrow();
});

test("a serve command routes only the three smart-HTTP requests it checks: a crafted path or query reaches nothing", async () => {
  const { alice, bob, link, links } = await shared("read");
  await bob.run(Join, { link, project: JOINED });
  const before = await head(alice, SHARED);
  const [url, grant] = link.split("#") as [string, string];
  const [, user, name, share] = new URL(url.replace(/^httpeers:/, "http:")).pathname.split("/");
  const serve = async (args: object) =>
    (
      await links["peer-bob"]?.fetch(
        "peer-alice",
        new Request(`http://local/runtimes/${user}/${name}/api/run`, {
          method: "POST",
          headers: { authorization: `Bearer ${grant}` },
          body: JSON.stringify({ args: [ServeRead.id, { share, ...args }] }),
        }),
      )
    )?.status;
  // a path the handler would read as receive-pack, however it is spelled
  for (const path of [
    "/git-receive-pack?",
    "/git-receive-pack/x/..",
    "/info/refs?service=git-receive-pack",
    "/./git-receive-pack",
    "/git-upload-pack/../git-receive-pack",
  ])
    expect(await serve({ method: "POST", path }), path).not.toBe(200);
  // receive-pack's refs through the read command, by its query
  expect(
    await serve({ method: "GET", path: "/info/refs", query: { service: "git-receive-pack" } }),
  ).toBe(403);
  // the service spelled as anything but a string is no service
  for (const service of [["git-receive-pack"], { 0: "git-receive-pack" }, 1])
    expect(
      await serve({ method: "GET", path: "/info/refs", query: { service } }),
      JSON.stringify(service),
    ).not.toBe(200);
  // an info/refs without a service, or another query key, is no request it serves
  expect(await serve({ method: "GET", path: "/info/refs" })).not.toBe(200);
  expect(
    await serve({
      method: "GET",
      path: "/info/refs",
      query: { service: "git-upload-pack", x: "y" },
    }),
  ).not.toBe(200);
  expect(await head(alice, SHARED)).toBe(before);
});
