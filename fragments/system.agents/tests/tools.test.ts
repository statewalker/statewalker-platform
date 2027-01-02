// The agent works with the application's commands under the owner's rules (statewalker/
// statewalker-root#941), on CellB on Node with the scripted model (`CALL <tool> <args>` calls a tool,
// then it answers "RESULT: <output>"; `HOLD <name>` waits until released). The test application
// with the probe (tests/app/probe): its commands exposed to agents are the agent's tools, by their
// ids with `.` and `/` as `_`; the owner's policy (read allow, write ask, admin block by default)
// decides each call; its run hook runs before a turn's first tool call; its plugin's instructions
// are the agent's; and an open view's context is what get-context returns.

import type { Server } from "node:http";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { Subscriber } from "@statewalker/core.host/testing";
import { type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import {
  AnswerApproval,
  Approvals,
  ID as ASSISTANT,
  DecideCalls,
  History,
  ListWaiting,
  RunTurn,
  Send,
  StopTurn,
} from "@statewalker/fragment.assistant/api";
import { ListFiles, ReadFile, StatFile, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { toolsApp } from "./app/application.ts";
import { app } from "./app/build.ts";
import {
  Charge,
  CONTEXT,
  Echo,
  PLUGIN_RULE,
  ProbeLog,
  RefuseRuns,
  Share,
  Whoami,
  Wipe,
} from "./app/probe/index.ts";
import { aliceVault, as, type Json, ownerModel, run, serve, texts } from "./helpers.ts";

const RT = "alice/agents-tools";
const tool = (id: string) => id.replace(/[^A-Za-z0-9_-]+/g, "_");
const call = (id: string, args: object = {}) => `CALL ${tool(id)} ${JSON.stringify(args)}`;

let model: ScriptedModel;
let endpoint: { server: Server; base: string };

beforeAll(async () => {
  model = scriptedModel();
  endpoint = await serve((r) => model.fetch(r));
});

afterAll(() => {
  endpoint?.server.close();
});

/** The hosts that run the harness (statewalker/statewalker-root#942): CellB on Node and workerd, or
 * those `AGENTS_HOSTS` names (CI's `apps` matrix runs Bun). */
const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];

test.each(HOSTS)(
  "%s: the agent calls the app's commands under the owner's policy",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: toolsApp.id });
      const alice = as(h, RT, "alice");
      const bob = as(h, RT, "bob");
      await alice("share", "bob", "write");
      await ownerModel(h, RT, endpoint.base);
      const said = async (text: string) => texts((await run(alice, Send, { text })).events);

      // a read runs as alice's agent; the run hook ran once before it; the agent goes on to answer
      const before = model.requests.length;
      const whoami = await said(call(Whoami.id));
      const me = JSON.stringify({ user: "alice", agent: "assistant" });
      expect(whoami).toEqual([
        `user: ${call(Whoami.id)}`,
        `tool: ${tool(Whoami.id)} {}`,
        `tool: answered: ${me}`,
        `agent: RESULT: ${me}`,
      ]);
      expect((await run(alice, ProbeLog)).runs).toEqual([{ text: call(Whoami.id), user: "alice" }]);
      // the probe's plugin's instructions are the agent's
      const sent = model.requests.slice(before).filter((r) => !r.summary && !r.classifier);
      expect(sent[0]?.system).toContain(PLUGIN_RULE);
      // a turn without a tool call runs no hook
      expect(await said("hello")).toEqual(["user: hello", "agent: OK"]);
      expect((await run(alice, ProbeLog)).runs).toHaveLength(1);

      // an admin's command is blocked by default: refused with its reason, nothing runs
      const wiped = (await said(call(Wipe.id))).join("\n");
      expect(wiped).toMatch(/tool: failed: .*blocked by your policy/);
      expect((await run(alice, ProbeLog)).wipes).toBe(0);

      // a write asks: in a dialog to alice alone (bob's page sees none), and runs once when allowed
      const tab = new Subscriber("alice", await h.connect(RT));
      const bobs = new Subscriber("bob", await h.connect(RT));
      const bench = dialogsView("alice");
      await run(alice, ShowWorkbench);
      const charging = run(alice, Send, { text: call(Charge.id, { amount: 5 }) });
      await tab.until(() => tab.model(bench)?.dialog, 30_000);
      const dialog = tab.model(bench).dialog;
      expect(dialog.message).toContain(Charge.id);
      expect(bobs.model(dialogsView("bob"))?.dialog).toBeFalsy();
      await tab.act(bench, "answer", { id: dialog.id, choice: "allow" });
      const charged = texts((await charging).events);
      expect(charged).toContain('tool: answered: {"charges":1}');
      expect(charged.at(-1)).toMatch(/^agent: /); // the turn goes on to an answer
      expect(charged.join("\n")).not.toMatch(/failed: waiting/);
      expect((await run(alice, ProbeLog)).charges).toBe(1);

      // denied, it does not run
      const denying = run(alice, Send, { text: call(Charge.id, { amount: 6 }) });
      await tab.until(() => tab.model(bench)?.dialog, 30_000);
      await tab.act(bench, "answer", { id: tab.model(bench).dialog.id, choice: "deny" });
      await denying;
      expect((await run(alice, ProbeLog)).charges).toBe(1);

      // an answer of two changes of files: each is asked about, one after the other, and the turn
      // goes on once both are answered (statewalker-platform#490)
      const change = (name: string) =>
        `CALL write ${JSON.stringify({ path: `/notes/${name}.md`, content: name })}`;
      const both = run(alice, Send, { text: `${change("no")}\n${change("yes")}` });
      const seen = new Set<string>();
      while (seen.size < 2) {
        const next = () => tab.model(bench)?.dialog;
        await tab.until(() => next() && !seen.has(next().id), 30_000);
        const { id, message } = next();
        seen.add(id);
        await tab.act(bench, "answer", { id, choice: /no\.md/.test(message) ? "deny" : "allow" });
      }
      await both;
      for (const [name, exists] of [
        ["no", false],
        ["yes", true],
      ] as const)
        expect(await run(alice, StatFile, { uri: `resource://notes/${name}.md` })).toMatchObject({
          exists,
        });
      expect((await run(alice, Approvals)).approvals).toEqual([]);

      // get-context: what the open views describe
      const context = (await said(call("org.statewalker.assistant/get-context"))).join("\n");
      expect(context).toContain(CONTEXT);

      // ask-user: the question reaches alice, her answer continues the turn
      const asking = run(alice, Send, {
        text: call("org.statewalker.assistant/ask-user", { title: "Color", question: "Which?" }),
      });
      await tab.until(() => tab.model(bench)?.dialog?.title === "Color", 30_000);
      await tab.act(bench, "answer", {
        id: tab.model(bench).dialog.id,
        choice: "ok",
        values: { answer: "blue" },
      });
      expect(texts((await asking).events).join("\n")).toContain(
        'RESULT: {"answers":{"answer":"blue"}}',
      );

      // file tools under the policy: they cannot wait on an approval, so reads asked about are
      // refused, and the shell is refused when reads are blocked, even with writes allowed
      const policy = async (level: string, value: string) =>
        run(alice, SetSetting, { key: `${ASSISTANT}/policy-${level}`, value, scope: "user" });
      await run(alice, WriteFile, { uri: "resource://notes/a.md", text: "A-TEXT\n" });
      const readA = 'CALL read {"path":"/notes/a.md"}';
      expect((await said(readA)).join("\n")).toContain("A-TEXT");
      await policy("read", "ask");
      const asked = (await said(readA)).join("\n");
      expect(asked).toMatch(/failed: .*asks before reading files/);
      expect(asked).not.toContain("tool: answered: A-TEXT");
      await policy("read", "block");
      await policy("write", "allow");
      const shell = (await said('CALL bash {"command":"cat /notes/a.md"}')).join("\n");
      expect(shell).toMatch(/failed: .*Reading files is blocked/);
      expect(shell).not.toContain("tool: answered: A-TEXT");
      await policy("read", "allow");
      await policy("write", "ask");

      // the app's commands in the shell (statewalker/statewalker-root#1190): as alice's agent, their
      // answers piped; one that asks alice, or is blocked, is refused with the reason and never runs
      const bash = async (command: string) =>
        (await said(`CALL bash ${JSON.stringify({ command })}`)).join("\n");
      expect(await bash("probe-whoami | jq -r '.user + \"+\" + .agent'")).toContain(
        "tool: answered: alice+assistant",
      );
      expect(await bash("files-read-document /notes/a.md | jq -r .markdown")).toMatch(
        /tool: answered: [\s\S]*\nA-TEXT\n/,
      );
      expect(await bash("echo /notes/a.md | doc-text | tr A-Z a-z")).toMatch(
        /tool: answered: [\s\S]*\na-text\n/,
      );
      const { charges, wipes } = await run(alice, ProbeLog);
      expect(await bash("probe-charge --amount 5")).toMatch(/is asked before .*call it as a tool/);
      expect(await bash("probe-wipe")).toMatch(/blocked by your policy/);
      expect(await run(alice, ProbeLog)).toMatchObject({ charges, wipes });

      // stop: a running turn ends
      // (one hold per host: the model is shared, and a released hold stays held)
      const hold = `stop-${host}`;
      const holding = run(alice, Send, { text: `HOLD ${hold}` });
      await model.held(hold);
      // of the session asked for: a thread's stop leaves this one running
      expect(await run(alice, StopTurn, { thread: "another" })).toEqual({ stopped: false });
      expect(await run(alice, StopTurn)).toEqual({ stopped: true });
      await holding;
      model.release(hold);
      expect(await run(alice, StopTurn)).toEqual({ stopped: false });
      // a turn of another session is not theirs to stop without its name
      const aside = `aside-${host}`;
      const elsewhere = run(alice, RunTurn, { text: `HOLD ${aside}`, thread: "aside" });
      await model.held(aside);
      expect(await run(alice, StopTurn)).toEqual({ stopped: false });
      expect(await run(alice, StopTurn, { thread: "aside" })).toEqual({ stopped: true });
      await elsewhere;
      model.release(aside);

      // with no page to ask, the write waits on alice's approval, kept while the runtime sleeps
      await h.restart(); // the pages' connections close
      await aliceVault(h, RT); // her vault's page again (the key is filled through it)
      const unanswered = (await run(alice, Send, { text: call(Charge.id, { amount: 7 }) })).events;
      const waiting = texts(unanswered);
      expect(waiting.at(-1)).toMatch(/agent: .*org\.example\.probe\/charge/);
      const count = (await run(alice, ProbeLog)).charges;
      await h.restart();
      await aliceVault(h, RT);
      const { approvals } = (await run(alice, Approvals)) as Json;
      expect(approvals).toHaveLength(1);
      // bob cannot answer alice's
      await expect(
        run(bob, AnswerApproval, { id: approvals[0].id, allow: true }),
      ).rejects.toThrow();
      const { events } = await run(alice, AnswerApproval, { id: approvals[0].id, allow: true });
      const answered = texts(events);
      // the call and its answer, turns apart, name the approval
      for (const [its, ok] of [
        [unanswered, undefined],
        [events, true],
      ] as const)
        expect(its.find((e: Json) => e.tool?.approval)?.tool).toMatchObject({
          approval: approvals[0].id,
          ...(ok ? { ok } : { command: Charge.id }),
        });
      expect(answered.join("\n")).toMatch(/answered: \{"charges":\d+\}/);
      expect((await run(alice, ProbeLog)).charges).toBe(count + 1);
      expect((await run(alice, Approvals)).approvals).toEqual([]);
    });
  },
  600_000,
);

test.each(HOSTS)(
  "%s: a turn that goes on from an approval knows its conversation, and that it read restricted data",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      const rt = `${RT}-restricted`;
      await h.api("runtime", rt, "create", { id: rt, owner: "alice", application: toolsApp.id });
      const alice = as(h, rt, "alice");
      await ownerModel(h, rt, endpoint.base);
      const key = `${ASSISTANT}/restricted-folders`;
      await run(alice, SetSetting, { key, value: "notes/salaries", scope: "user" });
      const uri = "resource://notes/salaries/2026.md";
      await run(alice, WriteFile, { uri, text: "SALARY\n" });
      const said = async (thread: string, text: string) =>
        texts((await run(alice, RunTurn, { text, thread })).events).join("\n");
      const share = (text: string) => call(Share.id, { text });

      expect(await said("pay", share("before"))).toContain('"shared":"before"');
      expect(await said("pay", call(Echo.id, { uri }))).toContain(uri);
      // one waits for its person, also while the runtime sleeps; allowed, it runs as it was shown
      expect(await said("pay", share("one"))).not.toContain('"shared"');
      await h.restart();
      await aliceVault(h, rt);
      const [asked] = (await run(alice, Approvals)).approvals;
      expect(Object.keys(asked)).not.toContain("thread");
      expect(asked.reason).toContain("(notes/salaries)");
      const on = await run(alice, AnswerApproval, { id: asked.id, allow: true });
      expect(texts(on.events).join("\n")).toContain('"shared":"one"');
      // the next one asks again
      expect(await said("pay", share("two"))).not.toContain('"shared"');
      const [next] = (await run(alice, Approvals)).approvals;
      const off = await run(alice, AnswerApproval, { id: next.id, allow: false });
      expect(texts(off.events).join("\n")).not.toContain('"shared"');
      expect(await said("other", share("three"))).toContain('"shared":"three"');
    });
  },
  300_000,
);

test.each(HOSTS)(
  "%s: a turn that plans changes nothing, by any tool, and the next one goes on from it (statewalker/statewalker-root#1237)",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      const rt = `${RT}-plan`;
      await h.api("runtime", rt, "create", { id: rt, owner: "alice", application: toolsApp.id });
      const alice = as(h, rt, "alice");
      await ownerModel(h, rt, endpoint.base);
      // the owner, whose settings allow everything
      for (const level of ["write", "admin"])
        await run(alice, SetSetting, {
          key: `${ASSISTANT}/policy-${level}`,
          value: "allow",
          scope: "user",
        });
      const uri = "resource://notes/a.md";
      await run(alice, WriteFile, { uri, text: "A-TEXT\n" });
      const turn = async (text: string, plan = true, thread = "t") =>
        (await run(alice, RunTurn, { text, thread, ...(plan ? { plan } : {}) })).events;
      const said = async (text: string, plan = true) =>
        texts(await turn(text, plan))
          .slice(1)
          .join("\n");
      // its size, from the storage: what was read before may be kept of its text
      const now = async () => (await run(alice, StatFile, { uri })).size;
      const bash = (command: string) => `CALL bash ${JSON.stringify({ command })}`;

      expect(await said("before the plan: B-WORD", false)).toBe("agent: OK");
      const first = model.requests.length;
      // the first of them is told what was said before, which the member is not shown
      expect((await turn("what would you do?"))[0]?.text).toBe("what would you do?");
      await run(alice, RunTurn, { text: "hello" });
      await run(alice, RunTurn, { text: "and here?", plan: true });
      expect(texts((await run(alice, History)).events)[0]).toBe("user: and here?");
      const read = await turn('CALL read {"path":"/notes/a.md"}');
      expect(texts(read).join("\n")).toContain("A-TEXT");
      expect(read.at(-1)).toMatchObject({ role: "agent", plan: true });
      const asked = JSON.stringify(model.requests.slice(first));
      // it knows what was said, and that it plans; it is offered no command that writes
      expect(asked).toContain("B-WORD");
      expect(asked).toContain("The user chose");
      expect(asked).not.toContain(WriteFile.id);

      for (const write of [
        call(WriteFile.id, { uri, text: "changed it" }),
        `CALL run_command ${JSON.stringify({ command: WriteFile.id, args: { uri, text: "x" } })}`,
        'CALL write {"path":"/notes/a.md","content":"changed it"}',
        'CALL edit {"path":"/notes/a.md","oldText":"A-TEXT","newText":"changed it"}',
        bash("echo changed it > /notes/a.md"),
        bash("rm /notes/a.md"),
        call(Charge.id, { amount: 5 }),
      ]) {
        const answer = await said(write);
        expect(answer, write).toMatch(/tool: failed|Permission denied/);
        expect(await now(), write).toBe("A-TEXT\n".length);
      }
      expect((await run(alice, ProbeLog)).charges).toBe(0);
      // the shell reads
      expect(await said(bash("cat /notes/a.md | wc -l"))).toContain("1");
      // a turn of another chat that writes meanwhile gives this one nothing
      const slow = said(bash("sleep 3; echo changed it > /notes/a.md; cat /notes/a.md"));
      await new Promise((r) => setTimeout(r, 1000));
      await turn(bash("echo other > /notes/b.md"), false, "other");
      expect(await slow).toContain("A-TEXT");
      expect(await now()).toBe("A-TEXT\n".length);
      // and the first plan of a chat takes nothing from one that builds meanwhile
      expect(await said("hello", false)).toBe("agent: OK");
      await turn("hello", false, "third");
      const builds = turn(
        bash("sleep 3; echo built > /notes/c.md && cat /notes/c.md"),
        false,
        "other",
      );
      await new Promise((r) => setTimeout(r, 1000));
      await turn("what would you do?", true, "third");
      expect(texts(await builds).join("\n")).toContain("answered: built");
      // built, by the same conversation, which knows the plan; no command answers the text it read
      // before (statewalker/statewalker-platform#996)
      const shown = async () => (await run(alice, ReadFile, { uri })).text;
      expect(await shown()).toBe("A-TEXT\n");
      const from = model.requests.length;
      expect(await said(bash("echo it is built > /notes/a.md"), false)).not.toMatch(
        /failed|denied/i,
      );
      expect(await now()).toBe("it is built\n".length);
      expect(await shown()).toBe("it is built\n");
      await turn('CALL write {"path":"/notes/a.md","content":"written"}', false);
      expect(await shown()).toBe("written");
      expect(JSON.stringify(model.requests.slice(from))).toContain("sleep 3");
    });
  },
  600_000,
);

test.each(HOSTS)(
  "%s: under Review a write waits while the agent goes on, and runs once accepted (statewalker/statewalker-root#1242)",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      const RT4 = "alice/agents-review";
      await h.api("runtime", RT4, "create", { id: RT4, owner: "alice", application: toolsApp.id });
      const alice = as(h, RT4, "alice");
      const bob = as(h, RT4, "bob");
      await alice("share", "bob", "write");
      await ownerModel(h, RT4, endpoint.base);
      await run(alice, SetSetting, {
        key: `${ASSISTANT}/policy-write`,
        value: "review",
        scope: "user",
      });
      const said = async (text: string) =>
        texts((await run(alice, RunTurn, { text, thread: "a" })).events);
      // no page is open, and nobody is asked: the agent goes on to its answer in the same turn
      const charged = await said(call(Charge.id, { amount: 5 }));
      expect(charged.join("\n")).toContain("tool: answered: Waits for review:");
      expect(charged.at(-1)).toMatch(/^agent: RESULT: Waits for review:/);
      expect((await run(alice, ProbeLog)).charges).toBe(0);
      await h.restart();
      await aliceVault(h, RT4);
      const { calls } = (await run(alice, ListWaiting, { thread: "a" })) as Json;
      expect(calls).toMatchObject([{ command: Charge.id, about: "amount: 5" }]);
      // bob, an editor, neither sees nor decides it
      const ids = [calls[0].id];
      expect((await run(bob, ListWaiting, {})).calls).toEqual([]);
      expect((await run(bob, DecideCalls, { ids, accept: true })).decided).toEqual([]);
      expect((await run(alice, ProbeLog)).charges).toBe(0);
      const { decided } = await run(alice, DecideCalls, { ids, accept: true });
      expect(decided).toMatchObject([{ state: "done", said: '{"charges":1}' }]);
      expect((await run(alice, ProbeLog)).charges).toBe(1);
      // the next turn is told
      const before = model.requests.length;
      await said("go on");
      const sent = model.requests.slice(before).filter((r) => !r.summary && !r.classifier);
      expect(sent[0]?.system).toContain('accepted, it ran, and answered: {"charges":1}');
    });
  },
  600_000,
);

test.each(HOSTS)(
  "%s: under Review the agent's file tools and shell write to the draft of their conversation (statewalker/statewalker-root#1243)",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      const RT5 = "alice/agents-draft";
      await h.api("runtime", RT5, "create", { id: RT5, owner: "alice", application: toolsApp.id });
      const alice = as(h, RT5, "alice");
      await ownerModel(h, RT5, endpoint.base);
      const policy = { key: `${ASSISTANT}/policy-write`, value: "review", scope: "user" };
      await run(alice, SetSetting, policy);
      const uri = (path: string) => `resource://notes/${path}`;
      const written = async (path: string) =>
        (await run(alice, StatFile, { uri: uri(path) })).exists
          ? (await run(alice, ReadFile, { uri: uri(path) })).text
          : undefined;
      await run(alice, WriteFile, { uri: uri("a.md"), text: "one\n" });
      await run(alice, WriteFile, { uri: uri("old.md"), text: "old\n" });
      const said = async (thread: string, tool: string, args: object) =>
        texts(
          (await run(alice, RunTurn, { text: `CALL ${tool} ${JSON.stringify(args)}`, thread }))
            .events,
        )
          .slice(1)
          .join("\n");
      const cat = { command: "cat /notes/a.md; ls /notes" };
      // two conversations at once, each with its own draft, and nobody asked
      const [one, two] = await Promise.all([
        said("one", "write", { path: "/notes/a.md", content: "from one\n" }),
        said("two", "write", { path: "/notes/a.md", content: "from two\n" }),
      ]);
      for (const answer of [one, two]) expect(answer).not.toMatch(/failed|waiting/);
      // the shell: a new file, and one removed
      expect(
        await said("one", "bash", { command: "echo new > /notes/b.md; rm /notes/old.md" }),
      ).not.toMatch(/failed|waiting/);
      expect(await said("one", "bash", cat)).toMatch(/from one\na\.md\nb\.md/);
      expect(await said("two", "bash", cat)).toMatch(/from two\na\.md\nold\.md/);
      expect([await written("a.md"), await written("b.md"), await written("old.md")]).toEqual([
        "one\n",
        undefined,
        "old\n",
      ]);
      await h.restart();
      await aliceVault(h, RT5);
      const { files } = (await run(alice, ListWaiting, { thread: "one" })) as Json;
      expect(files).toMatchObject([
        { uri: uri("a.md"), change: "changed" },
        { uri: uri("b.md"), change: "new" },
        { uri: uri("old.md"), change: "deleted" },
      ]);
      const uris = files.map((f: Json) => f.uri);
      const decided = await run(alice, DecideCalls, {
        ids: [],
        files: { thread: "one", uris },
        accept: true,
      });
      expect(new Set(decided.files.map((f: Json) => f.uri))).toEqual(new Set(uris));
      expect([await written("a.md"), await written("b.md"), await written("old.md")]).toEqual([
        "from one\n",
        "new\n",
        undefined,
      ]);
      // the other conversation's change of the same file is not written over it unasked
      const late = { ids: [], files: { thread: "two", uris: [uri("a.md")] }, accept: true };
      expect(await run(alice, DecideCalls, late)).toMatchObject({ since: [uri("a.md")] });
      expect(await written("a.md")).toBe("from one\n");
      // the agent is told
      const before = model.requests.length;
      await said("one", "bash", cat);
      const sent = model.requests.slice(before).filter((r) => !r.summary && !r.classifier);
      expect(sent[0]?.system).toContain('accepted by the person, written: "/notes/a.md"');
    });
  },
  600_000,
);

test("CellB on Node: an agent's calls pass the runtime entry's checks; a failing run hook stops them", async () => {
  await runOnHost(app, "cellb", async (h) => {
    const RT2 = "alice/agents-checks";
    await h.api("runtime", RT2, "create", { id: RT2, owner: "alice", application: toolsApp.id });
    const alice = as(h, RT2, "alice");
    const bob = as(h, RT2, "bob");
    await alice("share", "bob", "write");
    await ownerModel(h, RT2, endpoint.base);
    const said = async (who: typeof alice, text: string) =>
      texts((await run(who, Send, { text })).events).join("\n");

    // arguments the command's input refuses never run it (the harness checks them first)
    expect(await said(alice, call(Echo.id, { url: "x" }))).toMatch(
      /failed: (Validation failed|Invalid arguments)/,
    );
    // a URI hidden from agents is not found, as the entry would answer; another one runs
    await alice("setRules", [{ path: "resource://notes/secret", mode: "hidden", agent: true }]);
    expect(await said(alice, call(Echo.id, { uri: "resource://notes/secret/a" }))).toMatch(
      /No resource:\/\/notes\/secret\/a/,
    );
    expect(await said(alice, call(Echo.id, { uri: "resource://notes/open/a" }))).toContain(
      'tool: answered: {"uri":"resource://notes/open/a"}',
    );

    // an editor cannot loosen the owner's policy, only tighten it (the runtime's own setting)
    await run(bob, SetSetting, { key: `${ASSISTANT}/policy-admin`, value: "allow" });
    expect(await said(alice, call(Wipe.id))).toMatch(/blocked/i);
    await run(bob, SetSetting, { key: `${ASSISTANT}/policy-read`, value: "block" });
    expect(await said(alice, call(Echo.id, { uri: "resource://notes/open/b" }))).toMatch(
      /blocked/i,
    );
    await run(alice, SetSetting, { key: `${ASSISTANT}/policy-read`, value: "allow" });

    // the owner's choice for one command wins over its level (blocked here)
    const wipe = `${ASSISTANT}/policy-command-${Wipe.id.replace("/", ":")}`;
    const wiped = (await run(alice, ProbeLog)).wipes;
    await run(bob, SetSetting, { key: wipe, value: "allow" });
    expect(await said(alice, call(Wipe.id))).toMatch(/blocked/i);
    await run(bob, SetSetting, { key: wipe, value: null });
    await run(alice, SetSetting, { key: wipe, value: "allow", scope: "user" });
    expect(await said(alice, call(Wipe.id))).toMatch(/wiped/);
    expect((await run(alice, ProbeLog)).wipes).toBe(wiped + 1);
    await run(alice, SetSetting, { key: wipe, value: null, scope: "user" });

    // the policy is the owner's: allowed, an editor's agent still runs no admin's command
    await run(alice, SetSetting, {
      key: `${ASSISTANT}/policy-admin`,
      value: "allow",
      scope: "user",
    });
    const wipes = (await run(alice, ProbeLog)).wipes;
    expect(await said(alice, call(Wipe.id))).toMatch(/wiped/);
    expect(await said(bob, call(Wipe.id))).toMatch(/bob may not run org\.example\.probe\/wipe/);
    expect((await run(alice, ProbeLog)).wipes).toBe(wipes + 1);

    // a run hook that fails (a checkpoint that cannot be made) refuses the turn's calls
    await run(alice, RefuseRuns, { refuse: true });
    const before = (await run(alice, ProbeLog)).wipes;
    expect(await said(alice, call(Wipe.id))).toMatch(/PROBE: no checkpoint/);
    expect((await run(alice, ProbeLog)).wipes).toBe(before);
    await run(alice, RefuseRuns, { refuse: false });
  });
}, 600_000);

test.each(HOSTS)(
  "%s: a turn held to some files reaches no other, by any tool (statewalker/statewalker-platform#388)",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      const rt = `${RT}-held`;
      await h.api("runtime", rt, "create", { id: rt, owner: "alice", application: toolsApp.id });
      const alice = as(h, rt, "alice");
      await ownerModel(h, rt, endpoint.base);
      const key = `${ASSISTANT}/policy-write`;
      await run(alice, SetSetting, { key, value: "allow", scope: "user" });
      for (const [path, text] of [
        ["guide/a.md", "A-TEXT"],
        ["guide/drafts/c.md", "C-TEXT"],
        ["other/b.md", "B-TEXT"],
      ])
        await run(alice, WriteFile, { uri: `resource://notes/${path}`, text: `${text}\n` });
      const within = ["notes/guide", "!notes/guide/drafts"];
      const said = async (text: string, held = true) =>
        texts(
          (await run(alice, RunTurn, { text, thread: "t", ...(held ? { within } : {}) })).events,
        )
          .slice(1)
          .join("\n");
      const shell = `CALL bash ${JSON.stringify({ command: "cat /notes/guide/a.md; ls -R /notes; cat /notes/other/b.md /notes/guide/drafts/c.md" })}`;
      const write = 'CALL bash {"command":"echo new > /notes/other/new.md"}';

      // the file tools and the shell
      expect(await said('CALL read {"path":"/notes/guide/a.md"}')).toContain("A-TEXT");
      expect(await said('CALL read {"path":"/notes/other/b.md"}')).toMatch(/tool: failed/);
      const listed = await said(shell);
      expect(listed).toContain("A-TEXT");
      expect(listed).not.toMatch(/B-TEXT|C-TEXT|drafts:|other:/);
      expect(await said(write)).toMatch(/tool: failed/);
      // the commands
      const read = (path: string) => call(ReadFile.id, { uri: `resource://notes/${path}` });
      expect(await said(read("guide/a.md"))).toContain("A-TEXT");
      expect(await said(read("other/b.md"))).toMatch(/tool: failed/);
      const names = await said(call(ListFiles.id, { uri: "resource://notes" }));
      expect(names).toContain("guide");
      expect(names).not.toContain("other");
      // the same conversation held to nothing goes on with everything; nothing was written there
      const all = await said(shell, false);
      expect(all).toMatch(/B-TEXT[\s\S]*C-TEXT/);
      expect(all).not.toContain("new.md");
      // held again, its agent does not know what it read meanwhile; held to the same, it goes on;
      // held to less, it starts anew once more
      const known = async (text: string, files: string[]) => {
        const from = model.requests.length;
        await run(alice, RunTurn, { text, thread: "t", within: files });
        return JSON.stringify(model.requests.slice(from).map((r) => r.messages));
      };
      const again = await known('CALL read {"path":"/notes/guide/a.md"}', within);
      expect(again).toContain("A-TEXT");
      expect(again).not.toMatch(/B-TEXT|C-TEXT/);
      expect(await known("the same", within)).toContain("A-TEXT");
      expect(await known("more", ["notes/other", ...within])).toContain("A-TEXT");
      expect(await known("less", ["notes/other"])).not.toContain("A-TEXT");
      // nor can it find what it read before, or keep for later what it was not to know: by the
      // harness's search in past sessions, or its memory
      const memory = { kind: "user", actions: [{ op: "add", title: "kept", body: "KEPT-TEXT" }] };
      expect(await said(`CALL memory ${JSON.stringify(memory)}`, false)).toMatch(/tool: answered/);
      await said('CALL read {"path":"/notes/guide/drafts/c.md"}', false);
      const search = (query: string) => `CALL session_search ${JSON.stringify({ query })}`;
      expect(await said(search("TEXT"), false)).toMatch(/tool: answered/);
      const found = await known(search("TEXT"), within);
      expect(found).toMatch(/session_search/);
      expect(found).not.toMatch(/C-TEXT|KEPT-TEXT/);
      expect(JSON.stringify(model.requests.at(-1))).not.toContain("KEPT-TEXT");
      // a turn of another chat of theirs, held to nothing, runs meanwhile: each keeps its own files,
      // and so does a look at what was said
      const slow = `CALL bash ${JSON.stringify({ command: "cat /notes/guide/a.md; sleep 3; cat /notes/guide/a.md /notes/other/b.md" })}`;
      const holding = said(slow);
      await new Promise((r) => setTimeout(r, 1000));
      const free = await run(alice, RunTurn, { text: shell, thread: "free" });
      expect(texts(free.events).join("\n")).toMatch(/B-TEXT/);
      await run(alice, Approvals, {});
      const kept = await holding;
      expect(kept).toMatch(/A-TEXT[\s\S]*A-TEXT/);
      expect(kept).not.toContain("B-TEXT");
      // a conversation that read freely, held now: its agent starts anew, without what it read
      const from = model.requests.length;
      const { events } = await run(alice, RunTurn, { text: "and now?", thread: "free", within });
      expect(texts(events).at(-1)).toBe("agent: OK");
      const asked = JSON.stringify(model.requests.slice(from).map((r) => r.messages));
      expect(asked).toContain("and now?");
      expect(asked).not.toMatch(/B-TEXT|C-TEXT/);
      // held to nothing that is there, it still answers, and finds nothing
      const nowhere = { text: shell, thread: "free", within: ["elsewhere/x"] };
      const lost = texts((await run(alice, RunTurn, nowhere)).events)
        .slice(1)
        .join("\n");
      expect(lost).toMatch(/RESULT/);
      expect(lost).not.toMatch(/[ABC]-TEXT/);
    });
  },
  600_000,
);
