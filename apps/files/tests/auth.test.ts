// N1 (the consolidated spec's §12): a Biscuit token at the edge, the authorizer in the app
// runtime, read-only connections, agent tokens attenuated by their holder, an audit log.

import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { attenuate, hex, issueToken } from "@statewalker/core.sdk/access/tokens";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { Delete, ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const APP = "org.statewalker.app.files";

const setup = async () => {
  const h = localHost(catalog, { debug: true });
  const post = (token: string | undefined, method: string, name: string, ...args: unknown[]) =>
    h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: token ? { authorization: `Bearer ${token}` } : {},
        body: JSON.stringify({ name, args }),
      }),
    );
  const call = async (token: string, method: string, name: string, ...args: unknown[]) => {
    const res = await post(token, method, name, ...args);
    const body = (await res.json()) as Json;
    return { status: res.status, ...body };
  };
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  return { h, post, call, alice, bob };
};

test("without a token every route but sign-in answers 401; a forged or expired one too", async () => {
  const { h, post, alice } = await setup();
  expect((await post(undefined, "describe", "alice/files")).status).toBe(401);
  const content = (token?: string) =>
    h.fetch(
      new Request("http://local/api/runtime/content?name=alice/files&uri=resource://notes/a", {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }),
    );
  expect((await content()).status).toBe(401);
  expect((await h.fetch(new Request("http://local/ws/runtime/alice%2Ffiles"))).status).toBe(401);

  const other = generateKeypair();
  const forged = issueToken(hex(other.secretKey), "alice");
  expect((await post(forged, "describe", "alice/files")).status).toBe(401);
  expect((await content(forged)).status).toBe(401);
  const expired = issueToken(h.env.AUTH_SECRET_KEY as string, "alice", { ttl: -1000 });
  expect((await post(expired, "describe", "alice/files")).status).toBe(401);
  await expect(h.connectWith(expired, "alice/files")).rejects.toMatchObject({ status: 401 });

  // a token from sign-in works
  expect(
    (
      await post(alice, "create", "alice/files", {
        id: "alice/files",
        owner: "alice",
        application: APP,
      })
    ).status,
  ).toBe(200);
});

test("Alice cannot reach Bob's runtime; Bob, given read on Alice's, sees but cannot write", async () => {
  const { h, call, alice, bob } = await setup();
  const create = (token: string, id: string, owner: string) =>
    call(token, "create", id, { id, owner, application: APP });
  expect((await create(alice, "bob/stolen", "bob")).status).toBe(403); // not as someone else
  expect((await create(bob, "bob/notes", "bob")).status).toBe(200);
  expect((await call(alice, "describe", "bob/notes")).status).toBe(403);
  expect((await call(alice, "run", "bob/notes", ListFiles.id, {})).status).toBe(403);
  await expect(h.connectWith(alice, "bob/notes")).rejects.toMatchObject({ status: 403 });

  expect((await create(alice, "alice/files", "alice")).status).toBe(200);
  const write = { uri: "resource://notes/a.md", text: "# A" };
  expect((await call(alice, "run", "alice/files", WriteFile.id, write)).status).toBe(200);
  expect((await call(bob, "describe", "alice/files")).status).toBe(403);
  // only the owner shares
  expect((await call(bob, "share", "alice/files", "bob", "read")).status).toBe(403);
  expect((await call(alice, "share", "alice/files", "bob", "read")).status).toBe(200);

  expect((await call(bob, "describe", "alice/files")).status).toBe(200);
  const list = await call(bob, "run", "alice/files", ListFiles.id, { uri: "resource://notes" });
  expect(list.value.entries.map((e: Json) => e.name)).toContain("a.md");
  expect((await call(bob, "run", "alice/files", WriteFile.id, write)).status).toBe(403);
  expect((await call(bob, "install", "alice/files", "org.statewalker.image")).status).toBe(403);
  expect((await call(alice, "run", "alice/files", ShowExplorer.id, {})).status).toBe(200);

  // Bob's connection: he opens a file in an explorer of his own, not Alice's, and there cannot
  // write a field nor run an action
  const { surfaceId } = (await call(bob, "run", "alice/files", ShowExplorer.id, {})).value;
  const tab = new Subscriber("tab", await h.connectWith(bob, "alice/files"));
  await tab.until(() => tab.model(surfaceId)?.rows);
  expect(tab.surfaces()).not.toContain("explorer");
  expect(await tab.act(surfaceId, "click", { uri: write.uri, kind: "file" })).toEqual({ ok: true });
  const editor = `editor:${write.uri}`;
  await tab.until(() => tab.model(editor)?.text === "# A");
  const typed = await tab.stub.write(editor, "/text", "# B");
  expect(typed).toMatchObject({ accepted: false, refusal: "not-writable" });
  const saved = await tab.stub.run(editor, { name: "save", context: { text: "# B" } });
  expect(saved).toMatchObject({ accepted: false, refusal: "not-writable" });

  // Alice's connection writes and acts
  const own = new Subscriber("tab", await h.connectWith(alice, "alice/files"));
  await own.until(() => own.model("explorer")?.rows);
  expect(await own.act("explorer", "click", { uri: "resource://notes/a.md" })).toEqual({
    ok: true,
  });

  // the storage connection is the owner's only
  await expect(h.connectWith(bob, "alice/files", "storage")).rejects.toMatchObject({
    status: 403,
  });
  h.sleep();
});

test("an agent token, attenuated by its holder, runs agent read commands only", async () => {
  const { call, alice } = await setup();
  await call(alice, "create", "alice/files", {
    id: "alice/files",
    owner: "alice",
    application: APP,
  });
  const uri = "resource://notes/a.md";
  await call(alice, "run", "alice/files", WriteFile.id, { uri, text: "# A" });

  const agent = attenuate(
    alice,
    'check if operation("run"), command($c), class($c, "read"), exposed($c, "agent");',
  );
  const read = await call(agent, "run", "alice/files", ReadFile.id, { uri });
  expect(read).toMatchObject({ status: 200, value: { text: "# A" } });
  expect((await call(agent, "run", "alice/files", Delete.id, { uri, confirm: false })).status).toBe(
    403,
  );
  expect((await call(agent, "describe", "alice/files")).status).toBe(403);
  expect((await call(agent, "share", "alice/files", "eve", "admin")).status).toBe(403);

  // no widening: a block that claims more still fails the checks before it
  const widened = attenuate(agent, 'user("root"); operation("run"); check if true;');
  expect(
    (await call(widened, "run", "alice/files", Delete.id, { uri, confirm: false })).status,
  ).toBe(403);
  expect((await call(widened, "describe", "alice/files")).status).toBe(403);
});

test("every allowed and denied call leaves an audit line, without the token", async () => {
  const { h, call, alice, bob } = await setup();
  await call(alice, "create", "alice/files", {
    id: "alice/files",
    owner: "alice",
    application: APP,
  });
  await call(alice, "run", "alice/files", ListFiles.id, {});
  await call(bob, "run", "alice/files", ListFiles.id, {});
  const audit = (await h.api("runtime", "alice/files", "audit")) as Json[];
  expect(audit).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ user: "alice", operation: "create", decision: "allow" }),
      expect.objectContaining({
        user: "alice",
        operation: "run",
        command: "system.files/list",
        decision: "allow",
      }),
      expect.objectContaining({
        user: "bob",
        operation: "run",
        command: "system.files/list",
        decision: "deny",
      }),
    ]),
  );
  for (const line of audit) expect(line.id).toBeTruthy();
  const text = JSON.stringify(audit);
  expect(text).not.toContain(alice);
  expect(text).not.toContain(bob);
});
