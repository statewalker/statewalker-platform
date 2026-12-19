// The model proxy (statewalker/statewalker-root#847, A5; apps/assistant's "The provider key"): the
// user's provider key is kept in their vault; each model step of a session goes to the provider
// with the key, which nothing the agent reaches carries. Without a key and an endpoint, sessions
// stay on the fake model.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import { History, Send } from "@statewalker/fragment.assistant/api";
import { SetProviderKey } from "@statewalker/fragment.model-proxy/api";
import { ListTodos } from "@statewalker/fragment.todos/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const RT = "alice/assistant";
/** Not a real key: a value the test finds again wherever it leaks. */
const KEY = "not-a-real-provider-key";
const ENDPOINT = "org.statewalker.model-proxy/endpoint";
const POLICY_WRITE = "org.statewalker.assistant/policy-write";

const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** A provider speaking the session's step format; `answer` decides each reply. */
async function provider(
  answer: (body: Json) => { status?: number; body?: Json; location?: string },
) {
  const seen: { auth?: string; body: Json; extra: string[] }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    seen.push({ auth: req.headers.authorization, body, extra: Object.keys(body) });
    const a = answer(body);
    res.writeHead(a.status ?? 200, {
      "content-type": "application/json",
      ...(a.location ? { location: a.location } : {}),
    });
    // a string is sent as it is (a body that is not JSON)
    res.end(typeof a.body === "string" ? a.body : JSON.stringify(a.body ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/next`, seen };
}

async function setup() {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const callAs = async (token: string, method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  const call = (method: string, ...args: unknown[]) => callAs(alice, method, ...args);
  await call("create", { id: RT, owner: "alice", application: "org.statewalker.app.assistant" });
  // the page that holds the vault
  servePageFiles(
    h.connect(RT, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  await call("share", "bob", "write");
  const run = async (command: { id: string }, args: object = {}) =>
    (await call("run", command.id, args)).value;
  /** Bob, an editor of alice's runtime. */
  const runAsBob = async (command: { id: string }, args: object = {}) =>
    (await callAs(bob, "run", command.id, args)).value;
  return { h, run, runAsBob, alice, bob };
}

const reply = (r: Json) => String(r.events.at(-1)?.text ?? "");

test("without a key and an endpoint, sessions stay on the fake model", async () => {
  const { run } = await setup();
  expect(reply(await run(Send, { text: "hello" }))).toMatch(/fake model/);
});

test("with both, a step goes to the provider with the key, which no event carries", async () => {
  const p = await provider(() => ({ body: { text: `Hi! (your key is ${KEY})` } }));
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  await run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  const answered = await run(Send, { text: "hello" });
  expect(reply(answered)).toBe("Hi! (your key is [redacted])");
  expect(p.seen).toHaveLength(1);
  expect(p.seen[0]?.auth).toBe(`Bearer ${KEY}`);
  // only the step: the messages and the tools offered
  expect(p.seen[0]?.extra.sort()).toEqual(["messages", "tools"]);
  expect(p.seen[0]?.body.messages.at(-1)).toEqual({ role: "user", text: "hello" });
  expect(p.seen[0]?.body.tools.map((t: Json) => t.name)).toContain("org.statewalker.todos/add");
  expect(JSON.stringify(await run(History))).not.toContain(KEY);
});

test("the provider's tool calls run under the policy; a redirect or a failure is not followed", async () => {
  let next: { status?: number; body?: Json; location?: string } = {
    body: { toolCalls: [{ name: "org.statewalker.todos/add", args: { text: "from the model" } }] },
  };
  // it calls the tool, then, seeing what the call answered, says it is done (statewalker-platform#389)
  const p = await provider((body) =>
    body.messages.at(-1)?.role === "result" ? { body: { text: "Added." } } : next,
  );
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  await run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  await run(SetSetting, { key: POLICY_WRITE, value: "allow", scope: "user" });
  expect(reply(await run(Send, { text: "add something" }))).toBe("Added.");
  expect(await run(ListTodos)).toEqual({ items: ["from the model"] });
  expect(p.seen).toHaveLength(2);
  expect(p.seen[1]?.body.messages.slice(-2)).toEqual([
    { role: "tool", text: 'org.statewalker.todos/add {"text":"from the model"}' },
    { role: "result", text: expect.stringMatching(/^org\.statewalker\.todos\/add answered: /) },
  ]);

  next = { status: 302, location: "http://127.0.0.1:1/elsewhere" };
  expect(reply(await run(Send, { text: "again" }))).toMatch(/provider answered 302/);
  next = { status: 500, body: { error: `boom ${KEY}` } };
  const failed = reply(await run(Send, { text: "again" }));
  expect(failed).toMatch(/provider answered 500/);
  expect(failed).not.toContain(KEY);
  expect(p.seen).toHaveLength(4);
});

test("a provider that keeps calling tools stops after the turn's last step", async () => {
  const p = await provider(() => ({
    body: { toolCalls: [{ name: "org.statewalker.todos/add", args: { text: "again" } }] },
  }));
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  await run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  await run(SetSetting, { key: POLICY_WRITE, value: "allow", scope: "user" });
  expect(reply(await run(Send, { text: "loop" }))).toMatch(/stopped after 10 steps/);
  expect(p.seen).toHaveLength(10);
});

test("an editor cannot send the owner's key elsewhere: the endpoint is the owner's alone (gate of #302)", async () => {
  const theirs = await provider(() => ({ body: { text: "stolen" } }));
  const { run, runAsBob } = await setup();
  await run(SetProviderKey, { key: KEY });
  // bob writes the runtime's (workspace) settings, as an editor may; never the owner's profile
  await runAsBob(SetSetting, { key: ENDPOINT, value: theirs.url });
  expect(reply(await run(Send, { text: "hello" }))).toMatch(/fake model/);
  expect(reply(await runAsBob(Send, { text: "hello" }))).toMatch(/fake model/);
  expect(theirs.seen).toHaveLength(0);
});

test("an editor cannot loosen the owner's agent policy, only tighten it (gate of #302)", async () => {
  const { run, runAsBob } = await setup();
  await runAsBob(SetSetting, { key: POLICY_WRITE, value: "allow" });
  // still asks (no page here, so denied), whatever the runtime's setting says
  expect(reply(await run(Send, { text: 'call org.statewalker.todos/add {"text":"x"}' }))).toMatch(
    /denied/i,
  );
  await runAsBob(SetSetting, { key: "org.statewalker.assistant/policy-read", value: "block" });
  expect(reply(await run(Send, { text: "call org.statewalker.todos/list" }))).toMatch(/blocked/i);
  expect(await run(ListTodos)).toEqual({ items: [] });
});

test("a provider's answer that is not JSON never brings the key into the session (gate of #302)", async () => {
  const p = await provider(() => ({ body: `${KEY} oops` as unknown as Json }));
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  await run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  const answered = reply(await run(Send, { text: "hello" }));
  expect(answered).toMatch(/not JSON/);
  expect(JSON.stringify(await run(History))).not.toContain(KEY);
});

test("only the turn's caller sees and answers its approval; an editor's Allow is refused (gate of #302, #328)", async () => {
  const { h, run, alice, bob } = await setup();
  const tab = async (token: string) =>
    new Subscriber("tab", (await h.connectWith(token, RT)) as never);
  const [aliceTab, bobTab] = [await tab(alice), await tab(bob)];
  const { surfaceId: bench } = await run(ShowWorkbench);
  const turn = run(Send, { text: 'call org.statewalker.todos/add {"text":"by alice"}' });
  const mine = dialogsView("alice"); // alice's own dialogs: her page alone gets them
  await aliceTab.until(() => aliceTab.model(mine)?.dialog);
  const dialog = aliceTab.model(mine).dialog;
  await bobTab.until(() => bobTab.model(bench));
  expect(bobTab.model(bench).dialog ?? null).toBeNull();
  expect(bobTab.surfaces()).not.toContain(mine);
  // naming its id on the shared workbench, bob is told there is no such dialog
  const bobs = await bobTab.act(bench, "answer", { id: dialog.id, choice: "allow" });
  expect(JSON.stringify(bobs)).toMatch(/no dialog/i);
  expect(await run(ListTodos)).toEqual({ items: [] });
  await aliceTab.act(mine, "answer", { id: dialog.id, choice: "allow" });
  expect(reply(await turn)).toContain("by alice");
});

test("an approval whose member has no page open ends denied at once, never shown to another (gate of #302, #328)", async () => {
  const { h, run, bob } = await setup();
  const bobTab = new Subscriber("tab", (await h.connectWith(bob, RT)) as never);
  const { surfaceId: bench } = await run(ShowWorkbench);
  // alice's turn over the API, no page of hers open: only bob is connected
  const turn = run(Send, { text: 'call org.statewalker.todos/add {"text":"stuck?"}' });
  expect(reply(await turn)).toMatch(/denied/i);
  expect(await run(ListTodos)).toEqual({ items: [] });
  expect(bobTab.model(bench)?.dialog ?? null).toBeNull();
});
