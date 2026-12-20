// system.agents on the platform's hosts (statewalker/statewalker-root#940): its test application
// (tests/app: the assistant over system.agents, with the files fragment and the workbench). On CellB
// on Node the application's Worker holds statewalker-ai's harness, and a member's turn runs on the
// owner's model, here the scripted model served by this test over HTTP as an OpenAI-compatible
// endpoint: its answers follow the commands in the message (`CALL <tool> <args>`, else "OK").
// On plain Node no Worker runs: the status says "unavailable", and the assistant answers with its
// fake model.

import type { Server } from "node:http";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { runOnHost } from "@statewalker/devkit.app-shell.node/hosts";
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
import { GetAgentsStatus } from "../src/api.ts";
import { agentsApp } from "./app/application.ts";
import { app } from "./app/build.ts";
import { PLUGIN_RULE } from "./app/probe/index.ts";
import { as as asIn, KEY, ownerModel, run, SETTING, serve, texts } from "./helpers.ts";

const RT = "alice/agents";
const as = (h: Parameters<typeof asIn>[0], user: string) => asIn(h, RT, user);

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

test("CellB on Node: a member talks to the agent on the owner's model and key", async () => {
  await runOnHost(app, "cellb", async (h) => {
    await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: agentsApp.id });
    const alice = as(h, "alice");
    const bob = as(h, "bob");
    await alice("share", "bob", "write");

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
    // with no model chosen the assistant does not use the harness: its own model answers (until
    // statewalker/statewalker-root#945), and nothing reaches the endpoint the editor named
    const unset = (await run(alice, Send, { text: "hello" })).events as { text?: string }[];
    expect(unset.at(-1)?.text).toMatch(/fake model/);
    expect(stolen.seen).toBe(0);
    await run(alice, ClearSession);

    // the key goes to alice's vault, sealed by a page holding her password; her own settings
    await ownerModel(h, RT, endpoint.base);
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
    // no probe here: its plugin's instructions are not the agent's
    expect(sent[0]?.system).not.toContain(PLUGIN_RULE);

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

test("plain Node runs no harness: the status says unavailable; the assistant's fake model answers", async () => {
  await runOnHost(app, "node", async (h) => {
    await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: agentsApp.id });
    const alice = as(h, "alice");
    expect(await alice("run", GetAgentsStatus.id, {})).toMatchObject({
      available: false,
      reason: expect.stringMatching(/unavailable/),
    });
    // until the fake model retires (statewalker/statewalker-root#945)
    const { events } = await alice("run", Send.id, { text: "hello" });
    expect(texts(events).at(-1)).toMatch(/fake model/);
  });
}, 300_000);
