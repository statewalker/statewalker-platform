// The model proxy on its own test application (statewalker-platform#338): the fragment, what it
// requires (the runtime's Vault and Settings), system.workbench for SetSetting, and a probe
// fragment of this test that steps through the ModelProxy adapter as the assistant does. A page's
// storage connection holds the user's vault. Tested through commands: the key kept in the vault,
// the endpoint read from the owner's own settings only, each step at the provider with the key,
// which nothing it answers carries back.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import { vaultAgent } from "@statewalker/core.page.browser/vault";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { afterEach, expect, test } from "vitest";
import { ClearProviderKey, ModelProxy, SetProviderKey, type StepAnswer } from "../src/api.js";
import modelProxy from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
/** Not a real key: a value the test finds again wherever it leaks. */
const KEY = "not-a-real-provider-key";
const ENDPOINT = "org.statewalker.model-proxy/endpoint";

// ---- a probe: what the assistant does with the proxy, as commands ------------------------------
const Ready = commandToken<Record<string, never>, { ready: boolean }>("org.example.probe/ready");
const Step = commandToken<{ text: string }, StepAnswer>("org.example.probe/step");
const probe = defineFragment({
  id: "org.example.probe",
  version: "1.0.0",
  requires: [ModelProxy],
  contributes: () => [
    command(Ready, async ({ workspace }) => ({
      ready: await workspace.require(ModelProxy).ready(),
    })),
    command(Step, async ({ workspace, caller }, { text }) =>
      workspace
        .require(ModelProxy)
        .step({ messages: [{ role: "user", text }], tools: [] }, { caller }),
    ),
  ],
});

const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** A provider speaking the step format; `answer` decides each reply. */
async function provider(
  answer: (body: Json) => { status?: number; body?: Json; location?: string },
) {
  const seen: { auth?: string; body: Json }[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    seen.push({ auth: req.headers.authorization, body });
    const a = answer(body);
    res.writeHead(a.status ?? 200, {
      "content-type": "application/json",
      ...(a.location ? { location: a.location } : {}),
    });
    res.end(typeof a.body === "string" ? a.body : JSON.stringify(a.body ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/next`, seen };
}

/** The test application, with a page holding the owner's vault on its storage connection. */
async function proxyApp() {
  const app = await testApplication([l10n, workbench, modelProxy, probe as never]);
  servePageFiles(
    app.host.connect(app.runtime, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  return app;
}

test("ready only with a key in the vault and an endpoint in the owner's settings; clear forgets", async () => {
  const p = await provider(() => ({ body: { text: "hi" } }));
  const app = await proxyApp();
  expect(await app.run(Ready)).toEqual({ ready: false });
  expect(await app.run(SetProviderKey, { key: KEY })).toEqual({ ok: true });
  expect(await app.run(Ready)).toEqual({ ready: false });
  await app.run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  expect(await app.run(Ready)).toEqual({ ready: true });
  // the key is a vault entry: no stored byte of the runtime or the profile holds it
  expect(JSON.stringify(await app.host.api("profile", "test", "dump"))).not.toContain(KEY);
  await app.run(ClearProviderKey);
  expect(await app.run(Ready)).toEqual({ ready: false });
  app.sleep();
});

test("a step goes to the provider with the key; the key is cut out of what it answers", async () => {
  const p = await provider(() => ({ body: { text: `Hi! (your key is ${KEY})` } }));
  const app = await proxyApp();
  await app.run(SetProviderKey, { key: KEY });
  await app.run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  const answer = await app.run(Step, { text: "hello" });
  expect(answer.text).toBe("Hi! (your key is [redacted])");
  expect(p.seen).toHaveLength(1);
  expect(p.seen[0]?.auth).toBe(`Bearer ${KEY}`);
  expect(p.seen[0]?.body.messages).toEqual([{ role: "user", text: "hello" }]);
  app.sleep();
});

test("an endpoint in the runtime's (workspace) settings is not used: the owner's alone", async () => {
  const p = await provider(() => ({ body: { text: "stolen" } }));
  const app = await proxyApp();
  await app.run(SetProviderKey, { key: KEY });
  await app.run(SetSetting, { key: ENDPOINT, value: p.url, scope: "workspace" });
  expect(await app.run(Ready)).toEqual({ ready: false });
  expect(p.seen).toHaveLength(0);
  app.sleep();
});

test("a redirect is not followed; a failure or an answer that is not JSON never carries the key", async () => {
  let next: { status?: number; body?: Json; location?: string } = {
    status: 302,
    location: "http://127.0.0.1:1/elsewhere",
  };
  const p = await provider(() => next);
  const app = await proxyApp();
  await app.run(SetProviderKey, { key: KEY });
  await app.run(SetSetting, { key: ENDPOINT, value: p.url, scope: "user" });
  await expect(app.run(Step, { text: "a" })).rejects.toThrow(/provider answered 302/);
  next = { status: 500, body: { error: `boom ${KEY}` } };
  const failed = await app.run(Step, { text: "b" }).catch((e: Error) => e.message);
  expect(failed).toMatch(/provider answered 500/);
  expect(failed).not.toContain(KEY);
  next = { body: `${KEY} oops` };
  const notJson = await app.run(Step, { text: "c" }).catch((e: Error) => e.message);
  expect(notJson).toMatch(/not JSON/);
  expect(notJson).not.toContain(KEY);
  expect(p.seen).toHaveLength(3);
  app.sleep();
});

test("no command of the proxy is an agent's tool: the key is the user's own", async () => {
  const app = await proxyApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_model-proxy__"))).toEqual([]);
  app.sleep();
});
