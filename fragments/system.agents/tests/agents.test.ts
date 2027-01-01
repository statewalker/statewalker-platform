// system.agents on the platform's hosts (statewalker/statewalker-root#940): its test application
// (tests/app: the assistant over system.agents, with the files fragment and the workbench). On CellB
// on Node the application's Worker holds statewalker-ai's harness, and a member's turn runs on the
// owner's model, here the scripted model served by this test over HTTP as an OpenAI-compatible
// endpoint: its answers follow the commands in the message (`CALL <tool> <args>`, else "OK").
// On plain Node no Worker runs: the status says "unavailable", and so does a turn.

import type { Server } from "node:http";
import { type ScriptedModel, scriptedModel } from "@statewalker/ai-environment/scripted-model";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { ClearSession, History, Send } from "@statewalker/fragment.assistant/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting, ShowSettings } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { GetAgentsStatus, GetMissingModel, GetModelUsage, ID } from "../src/api.ts";
import { agentsApp } from "./app/application.ts";
import { app } from "./app/build.ts";
import { PLUGIN_RULE } from "./app/probe/index.ts";
import { as as asIn, KEY, ownerModel, run, SETTING, serve, texts } from "./helpers.ts";

const RT = "alice/agents";
const as = (h: Parameters<typeof asIn>[0], user: string) => asIn(h, RT, user);

let model: ScriptedModel;
let endpoint: { server: Server; base: string };
/** How long the endpoint waits before it answers (ms). */
let wait = 0;
/** The tokens the endpoint says it put in its cache. */
let written = 0;
/** Another endpoint an editor's settings point at: nothing may reach it. */
let stolen: { server: Server; base: string; seen: number };

beforeAll(async () => {
  model = scriptedModel();
  endpoint = await serve(async (r) => {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    const answer = await model.fetch(r);
    if (!written) return answer;
    // the provider says how much it put in its cache, as Anthropic does
    const text = (await answer.text()).replaceAll(
      '"cached_tokens":4',
      `"cached_tokens":4,"cache_write_tokens":${written}`,
    );
    return new Response(text, { status: answer.status, headers: answer.headers });
  });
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
    // told in one wording, its button only for who may choose it
    expect(await run(alice, GetMissingModel)).toEqual({
      missing: {
        why: "No model answers here yet: none is chosen. You choose it, for everyone here.",
        actions: [
          { label: "Choose a model", command: ShowSettings.id, args: { group: `${ID}/model` } },
        ],
      },
    });
    expect(await run(bob, GetMissingModel)).toEqual({
      missing: { why: "No model answers here yet: the owner has to set it up." },
    });

    // an editor's settings never choose the model: only the owner's own (their user scope)
    for (const [key, value] of Object.entries({
      provider: "openai",
      endpoint: `${stolen.base}/v1`,
      model: "m",
    }))
      await run(bob, SetSetting, { key: SETTING(key), value, scope: "workspace" });
    expect((await run(alice, GetAgentsStatus)).configured).toBe(false);
    // with no model chosen a turn says so, and nothing reaches the endpoint the editor named
    await expect(run(alice, Send, { text: "hello" })).rejects.toThrow(/model provider/);
    expect(stolen.seen).toBe(0);
    await run(alice, ClearSession, { confirm: false });

    // the key goes to alice's vault, sealed by a page holding her password; her own settings
    await ownerModel(h, RT, endpoint.base);
    expect(await run(alice, GetAgentsStatus)).toMatchObject({ available: true, configured: true });
    expect(await run(bob, GetMissingModel)).toEqual({});

    // the project's AGENTS.md, and a folder hidden from agents
    await run(alice, WriteFile, {
      uri: "resource://notes/AGENTS.md",
      text: "Project rule: answer in one word.\n",
    });
    await run(alice, WriteFile, { uri: "resource://notes/secret/key.txt", text: "HIDDEN-42\n" });
    await alice("setRules", [{ path: "resource://notes/secret", mode: "hidden", agent: true }]);

    // a turn, while the model is held and after; the chat fragment's views show it as it runs
    // (apps/chat/tests/agents.test.ts)
    const before = model.requests.length;
    const sending = run(alice, Send, { text: "HOLD chat" });
    await model.held("chat");
    model.release("chat");
    expect(texts((await sending).events)).toEqual(["user: HOLD chat", "agent: OK"]);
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
    written = 7;
    const bobs = await run(bob, Send, { text: "from bob" });
    written = 0;
    expect(texts(bobs.events)).toEqual(["user: from bob", "agent: OK"]);
    const alices = texts((await run(alice, History)).events).join("\n");
    expect(alices).toContain("Project rule");
    expect(alices).not.toContain("from bob");
    const bobsHistory = texts((await run(bob, History)).events).join("\n");
    expect(bobsHistory).toContain("from bob");
    expect(bobsHistory).not.toContain("Project rule");

    // what each of them used is recorded, as the chats' (statewalker/statewalker-root#1187)
    const usage = await run(alice, GetModelUsage);
    const line = (user: string) => usage.lines.find((l: { user: string }) => l.user === user);
    expect(line("bob")).toMatchObject({ for: ID, model: "scripted-model", cached: 4 });
    expect(line("bob")).toMatchObject({ input: 12, output: 3, requests: 1 });
    // two reads of a file, two requests each, and the held turn
    expect(line("alice")).toMatchObject({ input: 60, output: 15, requests: 5 });
    await expect(run(bob, GetModelUsage)).rejects.toThrow();

    // a turn that reaches the owner's monthly limit is stopped there, what it did kept
    const limit = (value: string) =>
      run(alice, SetSetting, { key: SETTING("monthly-tokens"), value, scope: "user" });
    await limit(String(usage.tokens + 1));
    wait = 1500;
    const stopped = texts(
      (await run(bob, Send, { text: 'CALL read {"path":"/notes/AGENTS.md"}' })).events,
    );
    wait = 0;
    expect(stopped[0]).toBe('user: CALL read {"path":"/notes/AGENTS.md"}');
    expect(stopped.at(-1)).toMatch(/^agent: The monthly limit of the owner's model is reached/);
    expect(stopped.join("\n")).not.toContain("RESULT:");
    // and no turn starts after it
    const asked = model.requests.length;
    await expect(run(alice, Send, { text: "more" })).rejects.toThrow(/monthly limit/);
    expect(model.requests.length).toBe(asked);
    await limit("");

    // a new session: the history starts again
    await run(alice, ClearSession, { confirm: false });
    expect((await run(alice, History)).events).toEqual([]);
    expect(texts((await run(alice, Send, { text: "again" })).events)).toEqual([
      "user: again",
      "agent: OK",
    ]);
  });
}, 600_000);

test("plain Node runs no harness: the status says unavailable, and so does a turn", async () => {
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
