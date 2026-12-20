// system.agents on the platform's hosts (statewalker/statewalker-root#940): its test application
// (tests/app: the assistant over system.agents, with the files fragment and the workbench). On CellB
// on Node the application's Worker holds statewalker-ai's harness, and a member's turn runs on the
// owner's model, here the scripted model served by this test over HTTP as an OpenAI-compatible
// endpoint: its answers follow the commands in the message (`CALL <tool> <args>`, else "OK").
// On plain Node no Worker runs: the status says "unavailable" and so does a send.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { apiPath } from "@statewalker/core.app-runtime";
import { servePageFiles } from "@statewalker/core.app-runtime/page";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { createVault, vaultAgent } from "@statewalker/core.page.browser/vault";
import { type HostRun, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import {
  ClearSession,
  chatView,
  History,
  Send,
  ShowChat,
} from "@statewalker/fragment.assistant/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GetAgentsStatus, ID, SetProviderKey } from "../src/api.ts";
import { agentsApp } from "./app/application.ts";
import { app } from "./app/build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/agents";
const KEY = "owner-model-key-5f2a";
const PASSWORD = "correct horse";
const SETTING = (key: string) => `${ID}/${key}`;

/** A local HTTP server answering with `fetch`, as a provider's endpoint is reached. */
async function serve(fetch: (request: Request) => Promise<Response>) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const response = await fetch(
      new Request(`http://127.0.0.1${req.url ?? "/"}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) =>
          typeof v === "string" ? [[k, v] as [string, string]] : [],
        ),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) for await (const c of response.body) res.write(c);
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

let model: ScriptedModel;
let endpoint: { server: Server; base: string };
/** Another endpoint an editor's settings point at: nothing may reach it. */
let stolen: { server: Server; base: string; seen: number };

beforeAll(async () => {
  model = scriptedModel();
  endpoint = await serve((r) => model.fetch(r));
  const s = { seen: 0 };
  stolen = Object.assign(
    s,
    await serve(async () => {
      s.seen += 1;
      return Response.json({});
    }),
  );
});

afterAll(() => {
  endpoint?.server.close();
  stolen?.server.close();
});

/** The runtime's public methods as `user`, through the host's edge. */
function as(h: HostRun, user: string) {
  return async (method: string, ...args: unknown[]): Promise<Json> => {
    if (!h.edge) throw new Error("no edge");
    const res = await h.edge.fetch(
      new Request(`http://local${apiPath("runtime", method, RT)}`, {
        method: "POST",
        headers: { authorization: `Bearer ${await h.edge.login(user)}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: string };
    if (body.error) throw new Error(body.error);
    return body.value;
  };
}

const texts = (events: Json[]) => events.map((e) => `${e.role}: ${e.text}`);

test("CellB on Node: a member talks to the agent on the owner's model and key", async () => {
  await runOnHost(app, "cellb", async (h) => {
    await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: agentsApp.id });
    const alice = as(h, "alice");
    const bob = as(h, "bob");
    await alice("share", "bob", "write");
    const run = (who: typeof alice, token: { id: string }, args: object = {}) =>
      who("run", token.id, args);

    // the harness runs here, but no model is chosen yet
    expect(await run(alice, GetAgentsStatus)).toMatchObject({
      available: true,
      configured: false,
    });

    // an editor's settings never choose the model: only the owner's own (their user scope)
    for (const [key, value] of Object.entries({
      provider: "openai",
      endpoint: `${stolen.base}/v1`,
      model: "m",
    }))
      await run(bob, SetSetting, { key: SETTING(key), value, scope: "workspace" });
    expect((await run(alice, GetAgentsStatus)).configured).toBe(false);
    await expect(run(alice, Send, { text: "hello" })).rejects.toThrow(/not chosen a model/);
    expect(stolen.seen).toBe(0);

    // the key goes to alice's vault, sealed by a page holding her password
    const { header } = await createVault(PASSWORD);
    await h.api("profile", "alice", "vaultCreate", header);
    servePageFiles(
      (await h.connect(RT, "storage")) as never,
      async () => {
        throw new Error("no storages here");
      },
      vaultAgent(async () => PASSWORD),
    );
    await run(alice, SetProviderKey, { key: KEY });
    for (const [key, value] of Object.entries({
      provider: "openai",
      endpoint: `${endpoint.base}/v1`,
      model: "scripted-model",
    }))
      await run(alice, SetSetting, { key: SETTING(key), value, scope: "user" });
    expect(await run(alice, GetAgentsStatus)).toMatchObject({ available: true, configured: true });

    // the project's AGENTS.md, and a folder hidden from agents
    await run(alice, WriteFile, {
      uri: "resource://notes/AGENTS.md",
      text: "Project rule: answer in one word.\n",
    });
    await run(alice, WriteFile, { uri: "resource://notes/secret/key.txt", text: "HIDDEN-42\n" });
    await alice("setRules", [{ path: "resource://notes/secret", mode: "hidden", agent: true }]);

    // in the Chat view: the turn shows while it runs (the user's row, the view busy, while the
    // model is held), then the answer comes and the turn's events stay
    const tab = new Subscriber("alice", await h.connect(RT));
    const view = chatView("alice");
    await run(alice, ShowChat);
    await tab.until(() => tab.model(view));
    const before = model.requests.length;
    await tab.write(view, "/text", "HOLD chat");
    const acting = tab.act(view, "send");
    await model.held("chat");
    await tab.until(() => tab.model(view)?.busy && tab.model(view)?.current?.length === 1);
    expect(tab.model(view).current).toEqual([{ who: "user", text: "HOLD chat" }]);
    expect(tab.model(view).rows).toEqual([]);
    model.release("chat");
    await acting;
    await tab.until(() => !tab.model(view)?.busy && tab.model(view)?.rows?.length === 2, 30_000);
    expect(tab.model(view).status).toBe("");
    expect(tab.model(view).rows).toEqual([
      { who: "user", text: "HOLD chat" },
      { who: "agent", text: "OK" },
    ]);
    // the owner's model, its key from her vault, the project's AGENTS.md in the instructions
    const sent = model.requests.slice(before).filter((r) => !r.summary && !r.classifier);
    expect(sent[0]?.model).toBe("scripted-model");
    expect(sent[0]?.authorization).toBe(`Bearer ${KEY}`);
    expect(sent[0]?.system).toContain("Project rule: answer in one word.");

    // the agent reads the project's files through its tools, as its user may
    const read = await run(alice, Send, { text: 'CALL read {"path":"/notes/AGENTS.md"}' });
    expect(texts(read.events)).toEqual([
      'user: CALL read {"path":"/notes/AGENTS.md"}',
      'tool: read {"path":"/notes/AGENTS.md"}',
      "tool: answered: Project rule: answer in one word.\n",
      "agent: RESULT: Project rule: answer in one word.\n",
    ]);

    // a file hidden from agents is not readable by the agent
    const hidden = await run(alice, Send, { text: 'CALL read {"path":"/notes/secret/key.txt"}' });
    const said = texts(hidden.events).join("\n");
    expect(said).toMatch(/tool: failed/);
    expect(said).not.toContain("HIDDEN-42");

    // members' sessions are their own
    const bobs = await run(bob, Send, { text: "from bob" });
    expect(texts(bobs.events)).toEqual(["user: from bob", "agent: OK"]);
    const alices = texts((await run(alice, History)).events).join("\n");
    expect(alices).toContain("Project rule");
    expect(alices).not.toContain("from bob");
    const bobsHistory = texts((await run(bob, History)).events).join("\n");
    expect(bobsHistory).toContain("from bob");
    expect(bobsHistory).not.toContain("Project rule");

    // a new session: the history starts again
    await run(alice, ClearSession);
    expect((await run(alice, History)).events).toEqual([]);
    expect(texts((await run(alice, Send, { text: "again" })).events)).toEqual([
      "user: again",
      "agent: OK",
    ]);
  });
}, 600_000);

test("plain Node runs no harness: the status and a send say unavailable", async () => {
  await runOnHost(app, "node", async (h) => {
    await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: agentsApp.id });
    const alice = as(h, "alice");
    expect(await alice("run", GetAgentsStatus.id, {})).toMatchObject({
      available: false,
      reason: expect.stringMatching(/unavailable/),
    });
    await expect(alice("run", Send.id, { text: "hello" })).rejects.toThrow(/unavailable/);
  });
}, 300_000);
