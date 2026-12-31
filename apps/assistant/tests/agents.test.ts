// The assistant application's agents on every host that runs statewalker-ai's harness
// (statewalker/statewalker-root#942): CellB on Node and on Bun, workerd, Cloudflare (`wrangler dev`,
// the harness in system.agents' own Worker) and CellB in a page. The
// owner keeps the model's key in her vault and names the model in her own settings; the model is
// statewalker-ai's scripted model, served by this test as an OpenAI-compatible endpoint (`CALL
// <tool> <args>` calls a tool, then it answers "RESULT: <output>"; anything else gets "OK"). A turn
// sends, a read tool runs (allowed by the default policy), and a write asks alice in a dialog and
// runs once she allows it. Run as it is, on CellB on Node and workerd; `AGENTS_HOSTS` names others
// (CI's `apps` matrix runs Bun, the page and Cloudflare).

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { apiPath } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type Host, type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Send } from "@statewalker/fragment.assistant/api";
import { AddTodo, ListTodos } from "@statewalker/fragment.todos/api";
import { ID as AGENTS, GetAgentsStatus, SetProviderKey } from "@statewalker/system.agents/api";
import { dialogsView, SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { assistantApp } from "../application.ts";
import { app } from "../scripts/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/assistant-agents";
const KEY = "owner-model-key-3b9e";
const PASSWORD = "correct horse";
const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];

let model: ScriptedModel;
let endpoint: { server: Server; base: string };

beforeAll(async () => {
  model = scriptedModel();
  const server = createServer(async (req, res) => {
    // CellB in a page reaches the model from the page's origin
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const response = await model.fetch(
      new Request(`http://127.0.0.1${req.url ?? "/"}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...cors });
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  // an idle connection is kept: closed after 5 seconds, it may go just as a host asks on it again
  server.keepAliveTimeout = 0;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  endpoint = { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
});

afterAll(() => {
  endpoint?.server.close();
  endpoint?.server.closeAllConnections();
});

/** A command run as `user`, through the host's JSON API. */
const runAs =
  (h: HostRun, user: string) =>
  async (token: { id: string }, args: object = {}): Promise<Json> => {
    if (h.edge) {
      const res = await h.edge.fetch(
        new Request(`http://local${apiPath("runtime", "run", RT)}`, {
          method: "POST",
          headers: { authorization: `Bearer ${await h.edge.login(user)}` },
          body: JSON.stringify({ name: RT, args: [token.id, args] }),
        }),
      );
      const body = (await res.json()) as {
        value?: unknown;
        error?: { code: string; message: string; data?: unknown };
      };
      if (body.error) throw new Error(body.error.message);
      return body.value;
    }
    return h.api("runtime", RT, "run", token.id, args);
  };

const texts = (events: Json[]) => events.map((e) => `${e.role}: ${e.text}`);
const tool = (id: string) => id.replace(/[^A-Za-z0-9_-]+/g, "_");
const call = (id: string, args: object = {}) => `CALL ${tool(id)} ${JSON.stringify(args)}`;

test.each(HOSTS)(
  "%s: a member's turn runs on the harness, under the owner's policy",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      await h.api("runtime", RT, "create", {
        id: RT,
        owner: "alice",
        application: assistantApp.id,
      });
      const run = runAs(h, "alice");
      expect(await run(GetAgentsStatus)).toMatchObject({ available: true });

      // the owner's model: her vault's key (a page holding her password), her own settings
      const { header } = await createVault(PASSWORD);
      await h.api("profile", "alice", "vaultCreate", header);
      servePageFiles(
        (await h.connect(RT, "storage")) as never,
        async () => {
          throw new Error("no storages here");
        },
        vaultAgent(async () => PASSWORD),
      );
      await run(SetProviderKey, { key: KEY });
      for (const [key, value] of Object.entries({
        provider: "openai",
        endpoint: `${endpoint.base}/v1`,
        model: "scripted-model",
      }))
        await run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });

      // a turn on the owner's model and key
      const before = model.requests.length;
      expect(texts((await run(Send, { text: "hello" })).events)).toEqual([
        "user: hello",
        "agent: OK",
      ]);
      const sent = model.requests.slice(before).filter((r) => !r.summary && !r.classifier);
      expect(sent[0]?.authorization).toBe(`Bearer ${KEY}`);
      // the planner's plugin joins: the agent is told of its skill
      expect(sent[0]?.system).toContain("- day-plan: ");
      // the todos' clear is the user's alone: not one of the agent's tools
      expect(sent[0]?.tools).toEqual(
        expect.arrayContaining([tool(ListTodos.id), tool(AddTodo.id)]),
      );
      expect(sent[0]?.tools).not.toContain("org_statewalker_todos_clear");

      // a read runs (the default policy allows reads)
      const listed = texts((await run(Send, { text: call(ListTodos.id) })).events);
      expect(listed).toContain('tool: answered: {"items":[]}');
      expect(listed.at(-1)).toBe('agent: RESULT: {"items":[]}');

      // a write asks alice in a dialog, and runs once she allows it
      const tab = new Subscriber("alice", await h.connect(RT));
      const bench = dialogsView("alice");
      const adding = run(Send, { text: call(AddTodo.id, { text: "Buy milk" }) });
      await tab.until(() => tab.model(bench)?.dialog, 60_000);
      expect(tab.model(bench).dialog.message).toContain(AddTodo.id);
      await tab.act(bench, "answer", { id: tab.model(bench).dialog.id, choice: "allow" });
      expect(texts((await adding).events)).toContain('tool: answered: {"items":["Buy milk"]}');
      expect(await run(ListTodos)).toEqual({ items: ["Buy milk"] });
    });
  },
  600_000,
);
