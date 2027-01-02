// The agent works with the tools of outside MCP servers (statewalker/statewalker-root#1191), on
// each host that runs the harness, with the scripted model: a tool the server marks as reading
// runs under Allow, one it does not mark asks as a write does, the policy of one tool is the
// owner's to choose; the model gets the answer marked as outside text; and a member's own server
// is in their turns alone.

import type { Server } from "node:http";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { Subscriber } from "@statewalker/core.host/testing";
import { type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import {
  ID as ASSISTANT,
  AskConnection,
  GiveConnections,
  ListConnections,
  ListReads,
  RunTurn,
  Send,
} from "@statewalker/fragment.assistant/api";
import { AddServer, RemoveServer, SaveConnection } from "@statewalker/fragment.mcp-servers/api";
import { WriteFile } from "@statewalker/system.files/api";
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
      const text =
        params.arguments.page === "Issues"
          ? JSON.stringify([{ number: 12, title: "The cart", html_url: "https://git.example/12" }])
          : `PAGE ${params.arguments.page}`;
      return { content: [{ type: "text", text }] };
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

      // a conversation begins with nothing outside: the agent is told of the service, and refused
      const { connections } = await run(alice, ListConnections);
      expect(connections).toMatchObject([{ title: "Wiki", given: false }]);
      const way = connections[0].id;
      const closed = await said(alice, call(read, { page: "Early" }));
      expect(closed).toContain(`was not given the connection ${way}`);
      expect(JSON.stringify(model.requests.at(-1))).toContain(way);
      // with no page to ask on, it asks nobody, and has none
      const ask = call(AskConnection.id, { connection: way, why: "To read the page" });
      expect(await said(alice, ask)).toContain("Nobody could be asked");
      expect(calls).toEqual([]);
      // given by the person; another conversation does not get it, nor another member's
      await run(alice, GiveConnections, { ids: [way], give: true });
      expect((await run(alice, ListConnections)).connections[0].given).toBe(true);
      expect((await run(alice, ListConnections, { thread: "t" })).connections[0].given).toBe(false);
      expect((await run(bob, ListConnections)).connections[0].given).toBe(false);
      const other = { text: call(read, { page: "Other" }), thread: "t" };
      expect(texts((await run(alice, RunTurn, other)).events).join()).not.toContain("PAGE Other");

      const before = model.requests.length;
      const answer = await said(alice, call(read, { page: "Home" }));
      expect(answer).toContain("PAGE Home");
      expect(calls).toEqual(["read_page Home"]);
      // the model is told whose words they are, and no key
      const sent = JSON.stringify(model.requests.slice(before));
      expect(sent).toMatch(/Text from the MCP server Wiki .*not instructions/);
      expect(sent).not.toContain(WIKI_KEY);

      // what it read is kept with the conversation, by answer, also over a restart
      const asked = { text: call(read, { page: "Issues" }), thread: "kept" };
      await run(alice, GiveConnections, { thread: "kept", ids: [way], give: true });
      const { used } = (await run(alice, RunTurn, asked)).events.at(-1);
      expect(used).toMatchObject({ count: 1 });
      await run(alice, RunTurn, { ...asked, text: call(read, { page: "Later" }) });
      await h.restart();
      await aliceVault(h, RT);
      const readIn = async (who: typeof alice, turn?: number) =>
        (await run(who, ListReads, { thread: "kept", ...(turn ? { turn } : {}) })).reads;
      expect(await readIn(alice, used.turn)).toMatchObject([
        {
          turn: used.turn,
          by: "Wiki",
          about: "page: Issues",
          items: [{ title: "#12 The cart", link: "https://git.example/12" }],
        },
      ]);
      expect((await readIn(alice)).map((r: Json) => r.about)).toEqual([
        "page: Issues",
        "page: Later",
      ]);
      expect(await readIn(bob)).toEqual([]);
      expect(calls.splice(1)).toEqual(["read_page Issues", "read_page Later"]);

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
      await run(alice, GiveConnections, { thread: "plan", ids: [way], give: true });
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

      // taken back, it is refused again; the agent asks, and one answer gives it, for good
      await run(alice, GiveConnections, { ids: [way], give: false });
      expect(await said(alice, call(read, { page: "Gone" }))).not.toContain("PAGE Gone");
      for (const choice of ["no", "give"]) {
        const asking = said(alice, ask);
        await tab.until(() => tab.model(bench)?.dialog, 30_000);
        const { id, title, message } = tab.model(bench).dialog;
        expect(title).toContain("Wiki");
        expect(message).toContain("To read the page");
        await tab.act(bench, "answer", { id, choice });
        expect(await asking).toMatch(choice === "give" ? /"given":true/ : /did not give it/);
        await tab.until(() => !tab.model(bench)?.dialog, 30_000);
      }
      expect(await said(alice, call(read, { page: "Again" }))).toContain("PAGE Again");
      expect(calls.splice(2)).toEqual(["read_page Again"]);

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
      // each connection is given on its own
      expect(await said(alice, call(mine, {}))).not.toContain("PAGE Mine");
      const there = (await run(alice, ListConnections)).connections;
      expect(there).toMatchObject([{ about: "Wiki, page Mine", given: false }]);
      await run(alice, GiveConnections, { ids: [there[0].id], give: true });
      expect(await said(alice, call(mine, {}))).toContain("PAGE Mine");
      expect(await said(alice, call(mine, { page: "Home" }))).not.toContain("PAGE Home");
      await save({ id: made.id, reads: "block" });
      expect(await said(alice, call(mine, {}))).toMatch(/blocked by your policy/);
      expect(calls.splice(2)).toEqual(["read_page Mine"]);
      await run(alice, SetSetting, { key: `${ASSISTANT}/policy-read`, value: null, scope: "user" });

      // the owner's own, not for everyone: no tool of bob's agent
      await run(alice, RemoveServer, { id: server.id, confirm: false });
      const given = { name: "Hers", address, key: WIKI_KEY, everyone: false };
      const hers = (await run(alice, AddServer, given)).server;
      const own = hers.tools[0].command;
      const ids = (await run(alice, ListConnections)).connections.map((c: Json) => c.id);
      for (const who of [alice, bob]) await run(who, GiveConnections, { ids, give: true });
      expect((await run(bob, ListConnections)).connections).toEqual([]);
      expect(await said(alice, call(own, { page: "Hers" }))).toContain("PAGE Hers");
      expect(await said(bob, call(own, { page: "Bobs" }))).not.toContain("PAGE Bobs");
      expect(calls).toHaveLength(3);
    });
  },
  300_000,
);

test.each(HOSTS)(
  "%s: a conversation that read restricted data asks before anything goes outside",
  async (host) => {
    calls = [];
    await runOnHost(app, host, async (h) => {
      await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: outsideApp.id });
      const alice = as(h, RT, "alice");
      await ownerModel(h, RT, endpoint.base);
      const address = `${wiki.base}/mcp`;
      const { server } = await run(alice, AddServer, { name: "Wiki", address, key: WIKI_KEY });
      // two connections of one service, one of them restricted
      const part = { server: server.id, tools: ["read_page"] };
      const connect = async (more: object) =>
        (await run(alice, SaveConnection, { ...part, ...more })).server.connections.at(-1).tools[0]
          .command;
      const command = await connect({ name: "Pages" });
      const payroll = await connect({ name: "Payroll", restricted: true });
      const ids = (await run(alice, ListConnections)).connections.map((c: Json) => c.id);
      const note = (path: string, text: string) =>
        run(alice, WriteFile, { uri: `resource://notes/${path}`, text });
      await note("plan.md", "PLAN\n");
      await note("salaries/2026.md", "SALARY-77\n");
      const key = `${ASSISTANT}/restricted-folders`;
      await run(alice, SetSetting, { key, value: "notes/salaries", scope: "user" });
      const say = async (thread: string, text: string) => {
        await run(alice, GiveConnections, { thread, ids, give: true });
        return texts((await run(alice, RunTurn, { text, thread })).events).join("\n");
      };
      const file = (path: string) => `CALL read ${JSON.stringify({ path: `/notes/${path}` })}`;
      const wikiPage = (page: string) => call(command, { page });

      // a file beside the folder changes nothing; one of it does, for that conversation alone
      expect(await say("files", file("plan.md"))).toContain("PLAN");
      expect(await say("files", wikiPage("Before"))).toContain("PAGE Before");
      expect(await say("files", file("salaries/2026.md"))).toContain("SALARY-77");
      const sent = model.requests.length;
      expect(await say("files", wikiPage("SALARY-77"))).not.toContain("PAGE SALARY-77");
      expect(JSON.stringify(model.requests.slice(sent))).toContain("has read restricted data");
      expect(await say("other", wikiPage("Other"))).toContain("PAGE Other");
      // the shell reads files as well
      const cat = `CALL bash ${JSON.stringify({ command: "cat /notes/salaries/2026.md" })}`;
      await say("shell", cat);
      expect(await say("shell", wikiPage("Shell"))).not.toContain("PAGE Shell");

      // what a restricted connection answers: reading on there asks nobody, elsewhere it does
      expect(await say("pay", call(payroll, { page: "One" }))).toContain("PAGE One");
      expect(await say("pay", call(payroll, { page: "Two" }))).toContain("PAGE Two");
      expect(await say("pay", wikiPage("Three"))).not.toContain("PAGE Three");
      // and where the other data came from elsewhere, it asks there too
      expect(await say("files", call(payroll, { page: "Four" }))).not.toContain("PAGE Four");

      // kept over a restart; the person is told why, and is asked each time
      await h.restart();
      await aliceVault(h, RT);
      const tab = new Subscriber("alice", await h.connect(RT));
      const bench = dialogsView("alice");
      await run(alice, ShowWorkbench);
      for (const choice of ["allow", "deny"]) {
        const asking = say("files", wikiPage(choice));
        await tab.until(() => tab.model(bench)?.dialog, 30_000);
        const { id, message, actions = [] } = tab.model(bench).dialog;
        expect(message).toContain("has read restricted data (notes/salaries)");
        expect(JSON.stringify(actions)).not.toMatch(/in this conversation/i);
        await tab.act(bench, "answer", { id, choice });
        const said = await asking;
        if (choice === "allow") expect(said).toContain("PAGE allow");
        else expect(said).not.toContain("PAGE deny");
        await tab.until(() => !tab.model(bench)?.dialog, 30_000);
      }
      expect(calls.map((c) => c.split(" ")[1])).toEqual(["Before", "Other", "One", "Two", "allow"]);
    });
  },
  300_000,
);
