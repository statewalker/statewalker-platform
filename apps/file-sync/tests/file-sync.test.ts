// The file-sync application (statewalker/statewalker-root#861): two peers share a folder and see
// each other's changes, on the Node host. Alice's and Bob's machines, each a Node host running
// the application, on one HTTPeers mesh (scripts/machines.ts). Driven through each runtime's
// command API at its edge, signed in as its owner.

import {
  Join,
  ListSync,
  ShareProject,
  ShowSync,
  Sync,
  Unshare,
} from "@statewalker/fragment.file-sync/api";
import { Log } from "@statewalker/fragment.git/api";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { afterEach, expect, test } from "vitest";
import { fileSyncApp } from "../application.ts";
import { type Host, machines } from "../scripts/machines.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

const SHARED = "resource://notes/shared";
const JOINED = "resource://notes/shared";

/** Runs commands on the user's runtime through its edge, signed in as the user. */
async function as(host: Host, user: string) {
  const token = await host.login(user);
  const run = async (command: { id: string }, args: object = {}) => {
    const res = await host.fetch(
      new Request(`http://local/runtimes/${user}/file-sync/api/run`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ args: [command.id, args] }),
      }),
    );
    const body = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${body.error?.message}`);
    return body.value;
  };
  return {
    run,
    write: (uri: string, text: string) => run(WriteFile, { uri, text }),
    read: async (uri: string) => (await run(ReadFile, { uri })).text as string,
  };
}

test("its layout opens the explorer and the Sync view", () => {
  expect(fileSyncApp.layout).toEqual([{ command: ShowExplorer.id }, { command: ShowSync.id }]);
});

test("two peers share a folder and see each other's changes (Node host)", async () => {
  const m = await machines(["alice", "bob"]);
  stop = m.stop;
  const alice = await as(m.hosts.alice as Host, "alice");
  const bob = await as(m.hosts.bob as Host, "bob");

  await alice.write(`${SHARED}/.project/manifest.json`, JSON.stringify({ name: "Shared" }));
  await alice.write(`${SHARED}/plan.md`, "# Plan\n\n- one\n");
  const { link } = await alice.run(ShareProject, { project: SHARED, peer: "peer-bob" });
  expect((await bob.run(ListSync)).self).toBe("peer-bob");

  await bob.run(Join, { link, project: JOINED });
  expect(await bob.read(`${JOINED}/plan.md`)).toBe("# Plan\n\n- one\n");

  await bob.write(`${JOINED}/plan.md`, "# Plan\n\n- one\n- two, by bob\n");
  await bob.write(`${JOINED}/notes/bob.md`, "bob's notes\n");
  expect(await bob.run(Sync, { project: JOINED })).toMatchObject({ pushed: true, conflicts: [] });
  expect(await alice.read(`${SHARED}/plan.md`)).toBe("# Plan\n\n- one\n- two, by bob\n");
  expect(await alice.read(`${SHARED}/notes/bob.md`)).toBe("bob's notes\n");

  await alice.write(`${SHARED}/alice.md`, "alice's\n");
  await bob.run(Sync, { project: JOINED });
  expect(await bob.read(`${JOINED}/alice.md`)).toBe("alice's\n");

  // the history is git's, on both sides: Bob's commit is in Alice's log
  const log = await alice.run(Log, { project: SHARED });
  expect(log.commits.map((c: Json) => c.author)).toContain("bob");

  // the share ends: Bob's next sync is refused, his changes stay committed on his side
  await alice.run(Unshare, { id: (await alice.run(ListSync)).shares[0].id, confirm: false });
  await bob.write(`${JOINED}/late.md`, "late\n");
  await expect(bob.run(Sync, { project: JOINED })).rejects.toThrow();
  await expect(alice.read(`${SHARED}/late.md`)).rejects.toThrow();
});
