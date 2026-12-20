// The agent works with the application's commands under the owner's rules (statewalker/
// statewalker-root#941), on CellB on Node with the scripted model (`CALL <tool> <args>` calls a tool,
// then it answers "RESULT: <output>"; `HOLD <name>` waits until released). The test application
// with the probe (tests/app/probe): its commands exposed to agents are the agent's tools, by their
// ids with `.` and `/` as `_`; the owner's policy (read allow, write ask, admin block by default)
// decides each call; its run hook runs before a turn's first tool call; its plugin's instructions
// are the agent's; and the Chat view's context is what get-context returns.

import type { Server } from "node:http";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { type Host, runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
import {
  AnswerApproval,
  Approvals,
  ID as ASSISTANT,
  Send,
  ShowChat,
  StopTurn,
} from "@statewalker/fragment.assistant/api";
import { WriteFile } from "@statewalker/system.files/api";
import { dialogsView, SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { toolsApp } from "./app/application.ts";
import { app } from "./app/build.ts";
import { Charge, CONTEXT, PLUGIN_RULE, ProbeLog, Whoami, Wipe } from "./app/probe/index.ts";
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
      await run(alice, ShowChat);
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

      // stop: a running turn ends
      // (one hold per host: the model is shared, and a released hold stays held)
      const hold = `stop-${host}`;
      const holding = run(alice, Send, { text: `HOLD ${hold}` });
      await model.held(hold);
      expect(await run(alice, StopTurn)).toEqual({ stopped: true });
      await holding;
      model.release(hold);
      expect(await run(alice, StopTurn)).toEqual({ stopped: false });

      // with no page to ask, the write waits on alice's approval, kept while the runtime sleeps
      await h.restart(); // the pages' connections close
      await aliceVault(h, RT); // her vault's page again (the key is filled through it)
      const waiting = texts(
        (await run(alice, Send, { text: call(Charge.id, { amount: 7 }) })).events,
      );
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
      const answered = texts(
        (await run(alice, AnswerApproval, { id: approvals[0].id, allow: true })).events,
      );
      expect(answered.join("\n")).toMatch(/answered: \{"charges":\d+\}/);
      expect((await run(alice, ProbeLog)).charges).toBe(count + 1);
      expect((await run(alice, Approvals)).approvals).toEqual([]);
    });
  },
  600_000,
);
