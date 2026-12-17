// The model proxy (statewalker/statewalker-root#847, A5; apps/assistant's "The provider key"): the
// user's provider key is kept in their vault; each model step of a session goes to the provider
// with the key, which nothing the agent reaches carries. Without a key and an endpoint, sessions
// stay on the fake model.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { localHost } from "@statewalker/core.host.node";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import { History, Send } from "@statewalker/fragment.assistant/api";
import { SetProviderKey } from "@statewalker/fragment.model-proxy/api";
import { ListTodos } from "@statewalker/fragment.todos/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const RT = "alice/assistant";
/** Not a real key: a value the test finds again wherever it leaks. */
const KEY = "not-a-real-provider-key";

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
    res.end(JSON.stringify(a.body ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/next`, seen };
}

async function setup() {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const call = async (method: string, ...args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const json = (await res.json()) as Json;
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(json)}`);
    return json;
  };
  await call("create", { id: RT, owner: "alice", application: "org.statewalker.app.assistant" });
  // the page that holds the vault
  servePageFiles(
    h.connect(RT, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  const run = async (command: { id: string }, args: object = {}) =>
    (await call("run", command.id, args)).value;
  return { h, run };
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
  await run(SetSetting, { key: "org.statewalker.model-proxy/endpoint", value: p.url });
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
  const p = await provider(() => next);
  const { run } = await setup();
  await run(SetProviderKey, { key: KEY });
  await run(SetSetting, { key: "org.statewalker.model-proxy/endpoint", value: p.url });
  await run(SetSetting, { key: "org.statewalker.assistant/policy-write", value: "allow" });
  await run(Send, { text: "add something" });
  expect(await run(ListTodos)).toEqual({ items: ["from the model"] });

  next = { status: 302, location: "http://127.0.0.1:1/elsewhere" };
  expect(reply(await run(Send, { text: "again" }))).toMatch(/provider answered 302/);
  next = { status: 500, body: { error: `boom ${KEY}` } };
  const failed = reply(await run(Send, { text: "again" }));
  expect(failed).toMatch(/provider answered 500/);
  expect(failed).not.toContain(KEY);
  expect(p.seen).toHaveLength(3);
});
