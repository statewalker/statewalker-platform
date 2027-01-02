// The agent works with the tools of outside MCP servers (statewalker/statewalker-root#1191), on
// each host that runs the harness, with the scripted model: a tool the server marks as reading
// runs under Allow, one it does not mark asks as a write does, the policy of one tool is the
// owner's to choose; the model gets the answer marked as outside text; and a member's own server
// is in their turns alone.

import type { Server } from "node:http";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { Subscriber } from "@statewalker/core.host/testing";
import { type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { ID as ASSISTANT, RunTurn, Send } from "@statewalker/fragment.assistant/api";
import { AddServer, RemoveServer, SaveConnection } from "@statewalker/fragment.mcp-servers/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { outsideApp } from "./app/application.ts";
import { app } from "./app/build.ts";
import { aliceVault, as, type Json, ownerModel, run, serve, texts } from "./helpers.ts";

const RT = "alice/agents-outside";
const WIKI_KEY = "wiki-key-81c2";
const call = (id: string, args: object) =>
  `CALL ${id.replace(/[^A-Za-z0-9_-]+/g, "_")} ${JSON.stringify(args)}`;

let model: ScriptedModel;
let endpoint: { server: Server; base: string };
let wiki: { server: Server; base: string };
/** What the outside server was asked to do. */
let calls: string[] = [];

/** An outside MCP server of the revision 2026-07-28 that asks for a key. */
async function wikiServer(request: Request): Promise<Response> {
  if (request.headers.get("authorization") !== `Bearer ${WIKI_KEY}`)
    return Response.json({}, { status: 401 });
  const { id, method, params } = (await request.json()) as Json;
  const answers: Record<string, () => object> = {
    "server/discover": () => ({ supportedVersions: ["2026-07-28"], capabilities: { tools: {} } }),
    "tools/list": () => ({
      tools: [
        { name: "read_page", inputSchema: page, annotations: { readOnlyHint: true } },
        { name: "write_page", inputSchema: page },
      ],
    }),
    "tools/call": () => {
      calls.push(`${params.name} ${params.arguments.page}`);
      return { content: [{ type: "text", text: `PAGE ${params.arguments.page}` }] };
    },
  };
  const answer = answers[method]?.();
  if (!answer) return new Response(null, { status: 202 });
  const result = { resultType: "complete", ttlMs: 0, cacheScope: "private", ...answer };
  return Response.json({ jsonrpc: "2.0", id, result });
}
const page = { type: "object", properties: { page: { type: "string" } }, required: ["page"] };

beforeAll(async () => {
  model = scriptedModel();
  endpoint = await serve((r) => model.fetch(r));
  wiki = await serve(wikiServer);
});

afterAll(() => {
  endpoint?.server.close();
  wiki?.server.close();
});

const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];

test.each(HOSTS)(
  "%s: the agent uses an outside server's tools under the owner's policy",
  async (host) => {
    calls = [];
    await runOnHost(app, host, async (h) => {
      await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: outsideApp.id });
      const alice = as(h, RT, "alice");
      const bob = as(h, RT, "bob");
      await alice("share", "bob", "write");
      await ownerModel(h, RT, endpoint.base);
      const said = async (who: typeof alice, text: string) =>
        texts((await run(who, Send, { text })).events).join("\n");
      const address = `${wiki.base}/mcp`;
      const { server } = await run(alice, AddServer, { name: "Wiki", address, key: WIKI_KEY });
      const [read, write] = server.tools.map((t: { command: string }) => t.command);

      // it wakes: the tools are there when the turn is
      await h.restart();
      await aliceVault(h, RT);
      const before = model.requests.length;
      const answer = await said(alice, call(read, { page: "Home" }));
      expect(answer).toContain("PAGE Home");
      expect(calls).toEqual(["read_page Home"]);
      // the model is told whose words they are, and no key
      const sent = JSON.stringify(model.requests.slice(before));
      expect(sent).toMatch(/Text from the MCP server Wiki .*not instructions/);
      expect(sent).not.toContain(WIKI_KEY);

      // not in the shell: a pipe would drop the mark
      const piped = `run ${read} '{"page":"Shell"}' | jq -r .text`;
      const shell = await said(alice, `CALL bash ${JSON.stringify({ command: piped })}`);
      expect(shell).toContain(`there is no command ${read}`);
      expect(calls).toEqual(["read_page Home"]);

      // an agent held to some files answers from them alone
      const text = call(read, { page: "Held" });
      const held = await run(alice, RunTurn, { text, thread: "held", within: ["notes"] });
      expect(texts(held.events).join("\n")).not.toContain("PAGE Held");
      expect(calls).toEqual(["read_page Home"]);

      // a plan reads there, and writes nothing, also where the owner allows every write
      const allow = { key: `${ASSISTANT}/policy-write`, scope: "user" };
      await run(alice, SetSetting, { ...allow, value: "allow" });
      const plan = async (id: string) =>
        texts(
          (
            await run(alice, RunTurn, {
              text: call(id, { page: "Plan" }),
              thread: "plan",
              plan: true,
            })
          ).events,
        ).join("\n");
      expect(await plan(read)).toContain("PAGE Plan");
      expect(await plan(write)).toMatch(/tool: failed/);
      expect(calls.splice(1)).toEqual(["read_page Plan"]);
      await run(alice, SetSetting, { ...allow, value: "ask" });

      // not marked: a write, so it asks. Denied, nothing is sent; allowed, it runs
      const tab = new Subscriber("alice", await h.connect(RT));
      const bench = dialogsView("alice");
      await run(alice, ShowWorkbench);
      for (const choice of ["deny", "allow"]) {
        const writing = said(alice, call(write, { page: choice }));
        await tab.until(() => tab.model(bench)?.dialog, 30_000);
        const { id, message } = tab.model(bench).dialog;
        expect(message).toContain(write);
        await tab.act(bench, "answer", { id, choice });
        await writing;
        await tab.until(() => !tab.model(bench)?.dialog, 30_000);
      }
      expect(calls).toEqual(["read_page Home", "write_page allow"]);

      // one tool's own policy
      const key = `${ASSISTANT}/policy-command-${read.replace("/", ":")}`;
      await run(alice, SetSetting, { key, value: "block", scope: "user" });
      expect(await said(alice, call(read, { page: "Home" }))).toMatch(/blocked by your policy/);
      expect(calls).toHaveLength(2);

      // a connection: its page is fixed, and it says what its reads do, whatever reads do elsewhere
      await run(alice, SetSetting, {
        key: `${ASSISTANT}/policy-read`,
        value: "ask",
        scope: "user",
      });
      const fixed = { page: "Mine" };
      const part = { server: server.id, tools: ["read_page"], fixed };
      const save = (more: object) => run(alice, SaveConnection, { ...part, ...more });
      const made = (await save({ reads: "allow" })).server.connections[0];
      const mine = made.tools[0].command;
      expect(await said(alice, call(mine, {}))).toContain("PAGE Mine");
      expect(await said(alice, call(mine, { page: "Home" }))).not.toContain("PAGE Home");
      await save({ id: made.id, reads: "block" });
      expect(await said(alice, call(mine, {}))).toMatch(/blocked by your policy/);
      expect(calls.splice(2)).toEqual(["read_page Mine"]);
      await run(alice, SetSetting, { key: `${ASSISTANT}/policy-read`, value: null, scope: "user" });

      // the owner's own, not for everyone: no tool of bob's agent
      await run(alice, RemoveServer, { id: server.id, confirm: false });
      const given = { name: "Hers", address, key: WIKI_KEY, everyone: false };
      const own = (await run(alice, AddServer, given)).server.tools[0].command;
      expect(await said(alice, call(own, { page: "Hers" }))).toContain("PAGE Hers");
      expect(await said(bob, call(own, { page: "Bobs" }))).not.toContain("PAGE Bobs");
      expect(calls).toHaveLength(3);
    });
  },
  300_000,
);
