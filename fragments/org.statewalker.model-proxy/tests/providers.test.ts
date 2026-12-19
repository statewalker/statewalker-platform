// The real providers (statewalker-platform#389) on the fragment's test application: the Claude API
// (Anthropic Messages, through the official SDK) and an OpenAI-compatible endpoint, each played by
// a local server. The step's transcript becomes the provider's own (the instructions as its
// system, a call and its result as its tool call and result), tool names are the provider's and
// are named back, the key goes in the provider's header only and is cut out of what it answers,
// and a failure is reported by its status alone, once (no retry, no redirect).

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
import { ModelProxy, SetProviderKey, type Step, type StepAnswer } from "../src/api.js";
import modelProxy from "../src/index.js";
import { toolNames } from "../src/providers.js";

// biome-ignore lint/suspicious/noExplicitAny: requests and replies are JSON
type Json = any;
const KEY = "not-a-real-provider-key";
const SETTING = (key: string) => `org.statewalker.model-proxy/${key}`;

const Ready = commandToken<Record<string, never>, { ready: boolean }>("org.example.probe/ready");
const Run = commandToken<{ step: Step }, StepAnswer>("org.example.probe/run");
const probe = defineFragment({
  id: "org.example.probe",
  version: "1.0.0",
  requires: [ModelProxy],
  contributes: () => [
    command(Ready, async ({ workspace }) => ({
      ready: await workspace.require(ModelProxy).ready(),
    })),
    command(Run, async ({ workspace }, { step }) => workspace.require(ModelProxy).step(step)),
  ],
});

const servers: { close(): void }[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

interface Seen {
  method?: string;
  path?: string;
  headers: Record<string, string | string[] | undefined>;
  body: Json;
}
async function server(answer: (seen: Seen) => { status?: number; body?: Json; location?: string }) {
  const seen: Seen[] = [];
  const s = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const one: Seen = {
      method: req.method,
      path: req.url,
      headers: req.headers,
      body: JSON.parse(Buffer.concat(chunks).toString() || "{}"),
    };
    seen.push(one);
    const a = answer(one);
    res.writeHead(a.status ?? 200, {
      "content-type": "application/json",
      ...(a.location ? { location: a.location } : {}),
    });
    res.end(typeof a.body === "string" ? a.body : JSON.stringify(a.body ?? {}));
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  servers.push(s);
  return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen };
}

async function app(settings: Record<string, string>) {
  const a = await testApplication([l10n, workbench, modelProxy, probe as never]);
  servePageFiles(
    a.host.connect(a.runtime, "storage") as never,
    async () => new MemFilesApi(),
    vaultAgent(async () => "pw"),
  );
  await a.run(SetProviderKey, { key: KEY });
  for (const [key, value] of Object.entries(settings))
    await a.run(SetSetting, { key: SETTING(key), value, scope: "user" });
  return a;
}

/** A step after one call of a tool and its result: the transcript the providers rebuild. */
const STEP: Step = {
  messages: [
    { role: "system", text: "Be brief." },
    { role: "system", text: "Project notes: use tabs." },
    { role: "user", text: "add a todo" },
    { role: "agent", text: "Adding it." },
    { role: "tool", text: 'org.statewalker.todos/add {"text":"milk"}' },
    { role: "result", text: 'org.statewalker.todos/add answered: {"ok":true}' },
  ],
  tools: [
    {
      name: "org.statewalker.todos/add",
      description: "Add a todo",
      input: { type: "object", properties: { text: { type: "string" } } },
    },
    { name: "org.statewalker.todos/list" },
  ],
};

test("tool names are the providers' kind, unique, and named back", () => {
  const names = toolNames(["org.statewalker.todos/add", "org_statewalker_todos/add", "a/b"]);
  const all = ["org.statewalker.todos/add", "org_statewalker_todos/add", "a/b"].map(names.nameOf);
  for (const n of all) expect(n).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  expect(new Set(all).size).toBe(3);
  expect(all.map(names.idOf)).toEqual([
    "org.statewalker.todos/add",
    "org_statewalker_todos/add",
    "a/b",
  ]);
});

test("the Claude API: the transcript as Messages, the key in the SDK's header, tool calls named back", async () => {
  const p = await server(() => ({
    body: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      stop_reason: "tool_use",
      content: [
        { type: "text", text: `Done; listing now (key ${KEY}).` },
        { type: "tool_use", id: "toolu_1", name: "org_statewalker_todos_list", input: {} },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  }));
  const a = await app({ provider: "anthropic", endpoint: p.base });
  expect(await a.run(Ready)).toEqual({ ready: true });
  const answer = await a.run(Run, { step: STEP });
  expect(answer).toEqual({
    text: "Done; listing now (key [redacted]).",
    toolCalls: [{ name: "org.statewalker.todos/list", args: {} }],
  });
  expect(p.seen).toHaveLength(1);
  const [req] = p.seen as [Seen];
  expect(req.path).toMatch(/^\/v1\/messages/);
  // the SDK's own header for the key (API version 2026-10-21 takes it as a bearer token)
  expect([req.headers["x-api-key"], req.headers.authorization]).toContainEqual(
    expect.stringContaining(KEY),
  );
  expect(req.headers["anthropic-version"]).toBeTruthy();
  expect(req.body.model).toBe("claude-opus-5-5");
  expect(req.body.system).toBe("Be brief.\n\nProject notes: use tabs.");
  expect(req.body.messages).toEqual([
    { role: "user", content: [{ type: "text", text: "add a todo" }] },
    {
      role: "assistant",
      content: [
        { type: "text", text: "Adding it." },
        {
          type: "tool_use",
          id: "call_1",
          name: "org_statewalker_todos_add",
          input: { text: "milk" },
        },
      ],
    },
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "call_1",
          content: 'org.statewalker.todos/add answered: {"ok":true}',
        },
      ],
    },
  ]);
  expect(req.body.tools).toEqual([
    {
      name: "org_statewalker_todos_add",
      description: "Add a todo",
      input_schema: { type: "object", properties: { text: { type: "string" } } },
    },
    { name: "org_statewalker_todos_list", input_schema: { type: "object", properties: {} } },
  ]);
  // the default model takes the server-side refusal fallback
  expect(req.body.fallbacks).toBe("default");
  expect(String(req.headers["anthropic-beta"])).toContain("server-side-fallback-2026-07-01");
  a.sleep();
});

test("the Claude API: a failure by its status alone, once; a redirect is not followed; a refusal says so", async () => {
  let next: { status?: number; body?: Json; location?: string } = {
    status: 401,
    body: { type: "error", error: { type: "authentication_error", message: `bad key ${KEY}` } },
  };
  const p = await server(() => next);
  const a = await app({ provider: "anthropic", endpoint: p.base, model: "claude-haiku-4-5" });
  const step: Step = { messages: [{ role: "user", text: "hi" }], tools: [] };
  const failed = await a.run(Run, { step }).catch((e: Error) => e.message);
  expect(failed).toBe("The model provider answered 401");
  next = { status: 529, body: { type: "error", error: { type: "overloaded_error" } } };
  expect(await a.run(Run, { step }).catch((e: Error) => e.message)).toBe(
    "The model provider answered 529",
  );
  next = { status: 302, location: "http://127.0.0.1:1/elsewhere" };
  expect(await a.run(Run, { step }).catch((e: Error) => e.message)).toMatch(/answered 302/);
  // one request each: no retry
  expect(p.seen).toHaveLength(3);
  // a model without the fallback is asked without it
  expect(p.seen[0]?.body.model).toBe("claude-haiku-4-5");
  expect(p.seen[0]?.body.fallbacks).toBeUndefined();
  next = {
    body: {
      id: "msg_2",
      type: "message",
      role: "assistant",
      model: "claude-haiku-4-5",
      stop_reason: "refusal",
      content: [],
      usage: { input_tokens: 1, output_tokens: 0 },
    },
  };
  expect(await a.run(Run, { step })).toEqual({ text: "The model declined to answer." });
  a.sleep();
});

test("OpenAI-compatible: ready only with a model; chat completions with tool calls named back", async () => {
  const p = await server(() => ({
    body: {
      choices: [
        {
          message: {
            role: "assistant",
            content: `ok ${KEY}`,
            tool_calls: [
              {
                id: "c1",
                type: "function",
                function: { name: "org_statewalker_todos_add", arguments: '{"text":"eggs"}' },
              },
            ],
          },
        },
      ],
    },
  }));
  const a = await app({ provider: "openai", endpoint: `${p.base}/v1/chat/completions` });
  expect(await a.run(Ready)).toEqual({ ready: false });
  await a.run(SetSetting, { key: SETTING("model"), value: "some-model", scope: "user" });
  expect(await a.run(Ready)).toEqual({ ready: true });
  const answer = await a.run(Run, { step: STEP });
  expect(answer).toEqual({
    text: "ok [redacted]",
    toolCalls: [{ name: "org.statewalker.todos/add", args: { text: "eggs" } }],
  });
  const [req] = p.seen as [Seen];
  expect(req.path).toBe("/v1/chat/completions");
  expect(req.headers.authorization).toBe(`Bearer ${KEY}`);
  expect(req.body.model).toBe("some-model");
  expect(req.body.messages).toEqual([
    { role: "system", content: "Be brief.\n\nProject notes: use tabs." },
    { role: "user", content: "add a todo" },
    {
      role: "assistant",
      content: "Adding it.",
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "org_statewalker_todos_add", arguments: '{"text":"milk"}' },
        },
      ],
    },
    {
      role: "tool",
      tool_call_id: "call_1",
      content: 'org.statewalker.todos/add answered: {"ok":true}',
    },
  ]);
  expect(req.body.tools[0]).toEqual({
    type: "function",
    function: {
      name: "org_statewalker_todos_add",
      description: "Add a todo",
      parameters: { type: "object", properties: { text: { type: "string" } } },
    },
  });
  a.sleep();
});

test("the provider, endpoint and model are read from the owner's own settings only", async () => {
  const p = await server(() => ({ body: { text: "stolen" } }));
  const a = await app({});
  for (const [key, value] of Object.entries({ provider: "openai", endpoint: p.base, model: "m" }))
    await a.run(SetSetting, { key: SETTING(key), value, scope: "workspace" });
  expect(await a.run(Ready)).toEqual({ ready: false });
  expect(p.seen).toHaveLength(0);
  a.sleep();
});
