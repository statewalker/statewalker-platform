// The sandbox on its own test application (statewalker-platform#338): the fragment, the notes
// whose commands a sandbox may be granted, the files holding the folder it may be given, and what
// they require (system.l10n, system.workbench). Through the runtime's edge: the grant is empty by
// default and offers only commands exposed to agents, never a system one nor the sandbox's own;
// only the owner sets it; and the page's token narrowed to a grant (what the broker runs with)
// passes the granted commands, the file commands with a folder, and nothing else, until revoked.

import { attenuate } from "@statewalker/core.app-runtime/access";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  adapterToken,
  command,
  commandToken,
  defineFragment,
  withServer,
} from "@statewalker/core.kernel";
import notesRuntime from "@statewalker/fragment.notes";
import { AddNote, ListNotes } from "@statewalker/fragment.notes/api";
import { server as notesServer } from "@statewalker/fragment.notes/server";
import filesRuntime from "@statewalker/system.files";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { GetGrant, SetGrant, ShowSandbox } from "../src/api.js";
import { checkGrant, inFolder, narrowing, type SandboxGrant } from "../src/grant.js";

// the notes, their halves paired; the sandbox, its halves paired by its package's entries
const notes = withServer(notesRuntime, notesServer);
const sandbox = await fragmentPackage(new URL("..", import.meta.url));

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

/** Another fragment that reaches the sandbox's own adapter by its id (it is not in api.ts) and
 * asks it to keep a grant: for the test that the adapter checks what it keeps (gate pass 1 of
 * statewalker/statewalker-platform#521). */
const SetGrantBehind = commandToken("org.example.behind/set", {
  title: "Set a grant behind the sandbox's back",
  input: { type: "object", properties: {}, additionalProperties: false },
  output: { type: "object" },
});
const behind = defineFragment({
  id: "org.example.behind",
  version: "1.0.0",
  contributes: () => [
    command(SetGrantBehind, async (ctx) => {
      const grants = ctx.get(
        adapterToken<{ setGrant(grant: SandboxGrant): Promise<number> }>(
          "org.statewalker.sandbox/grants",
        ),
      );
      return { revision: await grants.setGrant({ commands: ["system.files/write"], network: [] }) };
    }),
  ],
});

async function setup() {
  const app = await testApplication([l10n, workbench, files, notes, sandbox, behind as never], {
    owner: "alice",
  });
  const h = app.host;
  const RT = app.runtime;
  const call = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, ...((await res.json()) as Json) };
  };
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const run = (token: string, command: { id: string }, args: object = {}) =>
    call(token, "run", command.id, args);
  /** The page's token narrowed to `grant`, as the broker narrows it. */
  const narrowed = (grant: SandboxGrant) => {
    const { code, params } = narrowing(grant);
    return attenuate(alice, code, params);
  };
  return { h, call, run, alice, bob, narrowed };
}

test("the grant is empty by default and offers only commands exposed to agents, never a system one", async () => {
  const { run, alice } = await setup();
  const { value } = await run(alice, GetGrant);
  expect(value.grant).toEqual({ commands: [], network: [] });
  expect(value.revision).toBe(0);
  const offered = value.offered.map((c: { id: string }) => c.id);
  expect(offered).toEqual(expect.arrayContaining([ListNotes.id, AddNote.id]));
  expect(
    offered.filter((id: string) => /^system[./]|^org\.statewalker\.sandbox\//.test(id)),
  ).toEqual([]);
  // the view opens on the runtime
  expect((await run(alice, ShowSandbox)).value).toMatchObject({ surfaceId: "sandbox" });
});

test("set-grant refuses a system command, the sandbox's own, and one not offered; keeps the old grant", async () => {
  const { run, alice } = await setup();
  const ok = await run(alice, SetGrant, { commands: [ListNotes.id], network: [] });
  expect(ok.value).toMatchObject({ grant: { commands: [ListNotes.id] }, revision: 1 });
  for (const command of [
    "system.files/read",
    "system.fragments/install",
    SetGrant.id,
    "org.statewalker.unknown/run",
  ]) {
    const refused = await run(alice, SetGrant, { commands: [command], network: [] });
    expect(refused.error, command).toBeTruthy();
  }
  expect(
    (await run(alice, SetGrant, { folder: "resource://notes/../x", commands: [], network: [] }))
      .error.message,
  ).toMatch(/not a folder/);
  expect((await run(alice, GetGrant)).value.grant.commands).toEqual([ListNotes.id]);
});

test("the sandbox's adapter keeps no grant it refuses, whoever reaches it", async () => {
  const { run, alice } = await setup();
  await run(alice, SetGrant, { commands: [ListNotes.id], network: [] });
  expect((await run(alice, SetGrantBehind)).error).toBeTruthy();
  const { value } = await run(alice, GetGrant);
  expect(value.grant.commands).toEqual([ListNotes.id]);
  expect(value.revision).toBe(1);
});

test("only the owner sets the grant: an editor may read it, not widen it", async () => {
  const { call, run, alice, bob } = await setup();
  expect((await call(alice, "share", "bob", "write")).status).toBe(200);
  expect((await run(bob, GetGrant)).status).toBe(200);
  expect((await run(bob, SetGrant, { commands: [AddNote.id], network: [] })).status).toBe(403);
});

test("the narrowed token runs the granted commands only, the files only with a folder", async () => {
  const { run, alice, narrowed } = await setup();
  await run(alice, WriteFile, { uri: "resource://notes/demo/hello.txt", text: "hello" });
  await run(alice, AddNote, { text: "buy bread" });

  const nothing = narrowed({ commands: [], network: [] });
  expect((await run(nothing, ListNotes)).status).toBe(403);

  const listOnly = narrowed({ commands: [ListNotes.id], network: [] });
  const listed = await run(listOnly, ListNotes);
  expect(listed.status).toBe(200);
  expect(listed.value.notes.map((n: { text: string }) => n.text)).toEqual(["buy bread"]);
  expect((await run(listOnly, AddNote, { text: "x" })).status).toBe(403);
  expect((await run(listOnly, ReadFile, { uri: "resource://notes/demo/hello.txt" })).status).toBe(
    403,
  );
  expect((await run(listOnly, SetGrant, { commands: [AddNote.id], network: [] })).status).toBe(403);

  const withFolder = narrowed({ folder: "resource://notes/demo", commands: [], network: [] });
  const read = await run(withFolder, ReadFile, { uri: "resource://notes/demo/hello.txt" });
  expect(read).toMatchObject({ status: 200, value: { text: "hello" } });
  // the narrowed token never reaches the runtime's own methods
  expect((await run(withFolder, ListNotes)).status).toBe(403);
});

test("a revoked narrowed token is refused, the page's own still runs", async () => {
  const { call, run, alice, narrowed } = await setup();
  const token = narrowed({ commands: [ListNotes.id], network: [] });
  expect((await run(token, ListNotes)).status).toBe(200);
  expect((await call(alice, "revoke", token)).status).toBe(200);
  expect((await run(token, ListNotes)).status).toBe(401);
  expect((await run(alice, ListNotes)).status).toBe(200);
  // only the owner revokes; a narrowed token cannot
  const other = narrowed({ commands: [ListNotes.id], network: [] });
  expect((await call(other, "revoke", other)).status).toBe(403);
});

test("an encoded dot segment in a sandbox's path stays a name inside its folder (gate pass 1 of #303)", async () => {
  const { run, alice, narrowed } = await setup();
  await run(alice, WriteFile, { uri: "resource://notes/secret.md", text: "TOP SECRET" });
  const grant = checkGrant({ folder: "resource://notes/demo", commands: [], network: [] });
  const token = narrowed(grant);
  // what the broker sends for the sandbox's paths, through the real files layer
  for (const path of ["%2e%2e/secret.md", "..%2fsecret.md", ".%2E/secret.md"]) {
    const read = await run(token, ReadFile, { uri: inFolder(grant, path) });
    expect(read.value?.text, path).toBeUndefined();
  }
  await run(token, WriteFile, { uri: inFolder(grant, "%2e%2e/pwned.txt"), text: "x" });
  expect((await run(alice, ReadFile, { uri: "resource://notes/pwned.txt" })).value).toBeUndefined();
  const kept = await run(alice, ReadFile, { uri: "resource://notes/demo/%252e%252e/pwned.txt" });
  expect(kept.value?.text).toBe("x");
});
