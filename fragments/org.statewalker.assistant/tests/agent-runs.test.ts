// An agent's run, end to end on a test application (statewalker/statewalker-root#858): before a
// turn's first tool call, every `AgentRunHooks` provided runs (the git fragment checkpoints there);
// a failing hook stops the turn's calls; each call runs under the caller's token narrowed for the
// agent (`asAgent`), so path rules for agents hold for it.

import { localHost } from "@statewalker/core.host.node";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  provide,
} from "@statewalker/core.kernel";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { AgentRunHooks, Send, type SessionEvent } from "../src/api.js";
import assistant from "../src/index.js";

const Whoami = commandToken<Record<string, never>, { user: string; agent?: string }>(
  "org.example.probe/whoami",
  { access: "read", expose: ["agent"], input: { type: "object", additionalProperties: false } },
);
const runs: { text: string; user?: string }[] = [];
let refuse = false;
const probe = defineFragment({
  id: "org.example.probe",
  version: "1.0.0",
  contributes: () => [
    command(Whoami, async (scope) => {
      const { user, agent } = scope.runtime.principal({ caller: scope.caller });
      return { user, ...(agent ? { agent } : {}) };
    }),
    provide(AgentRunHooks, {
      level: "workspace",
      create: () => ({
        async before(run) {
          runs.push(run);
          if (refuse) throw new Error("no checkpoint");
        },
      }),
    }),
  ],
});
const app: Application = {
  id: "org.example.app.agent-runs",
  version: "1.0.0",
  fragments: [l10n.id, workbench.id, assistant.id, probe.id],
};
const RT = "alice/agent-runs";

async function setUp() {
  runs.length = 0;
  refuse = false;
  const h = localHost(newCatalog([app], [l10n, workbench, assistant, probe]));
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const send = async (text: string) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${alice}` },
        body: JSON.stringify({ name: RT, args: [Send.id, { text }] }),
      }),
    );
    expect(res.status).toBe(200);
    return ((await res.json()) as { value: { events: SessionEvent[] } }).value.events;
  };
  return { send };
}

test("a tool call runs as the user's agent, after the run's hooks", async () => {
  const { send } = await setUp();
  const events = await send(`call ${Whoami.id} {}`);
  expect(runs).toEqual([{ text: `call ${Whoami.id} {}`, user: "alice" }]);
  expect(events.at(-1)?.text).toBe(
    `${Whoami.id} answered: ${JSON.stringify({ user: "alice", agent: "assistant" })}`,
  );
});

test("a turn without tool calls runs no hook", async () => {
  const { send } = await setUp();
  await send("tools");
  expect(runs).toEqual([]);
});

test("a failing hook stops the turn's calls", async () => {
  const { send } = await setUp();
  refuse = true;
  const events = await send(`call ${Whoami.id} {}`);
  expect(runs.length).toBe(1);
  expect(events.some((e) => e.role === "tool")).toBe(false);
  expect(events.at(-1)?.text).toContain("no checkpoint");
});

// The entry's checks, made for a call that does not pass the entry: the level, the URIs named.
const Secret = commandToken<{ uri: string }, { uri: string }>("org.example.guarded/secret", {
  access: "read",
  expose: ["agent"],
  input: {
    type: "object",
    properties: { uri: { type: "string" } },
    required: ["uri"],
    additionalProperties: false,
  },
});
const Admin = commandToken<Record<string, never>, string>("org.example.guarded/admin", {
  access: "admin",
  expose: ["agent"],
  input: { type: "object", additionalProperties: false },
});
const guarded = defineFragment({
  id: "org.example.guarded",
  version: "1.0.0",
  rules: [{ path: "resource://p/secret", mode: "hidden", agent: true }],
  contributes: () => [
    command(Secret, async (_scope, { uri }) => ({ uri })),
    command(Admin, async () => "administered"),
  ],
});

async function guardedRuntime() {
  refuse = false;
  const appG = { ...app, id: "org.example.app.guarded", fragments: [...app.fragments, guarded.id] };
  const h = localHost(newCatalog([appG], [l10n, workbench, assistant, probe, guarded]));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: appG.id });
  await h.api("runtime", RT, "share", "bob", "editor");
  const run = async (token: string, id: string, args: object) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [id, args] }),
      }),
    );
    return (await res.json()) as { value: { events: SessionEvent[] } };
  };
  const send = async (token: string, text: string) =>
    (await run(token, Send.id, { text })).value.events;
  const allowAdmin = (token: string) =>
    run(token, SetSetting.id, {
      key: "org.statewalker.assistant/policy-admin",
      value: "allow",
      scope: "user",
    });
  return { alice, bob, send, allowAdmin };
}

test("a call naming a URI the agent may not see fails as the entry would (404)", async () => {
  const { alice, send } = await guardedRuntime();
  const hidden = await send(alice, `call ${Secret.id} {"uri":"resource://p/secret/a"}`);
  expect(hidden.at(-1)?.text).toMatch(/failed: No resource:\/\/p\/secret\/a/);
  const shown = await send(alice, `call ${Secret.id} {"uri":"resource://p/open/a"}`);
  expect(shown.at(-1)?.text).toContain('answered: {"uri":"resource://p/open/a"}');
});

test("an agent runs no command above its user's level, whatever the policy allows", async () => {
  const { alice, bob, send, allowAdmin } = await guardedRuntime();
  // the policy is the owner's: allowed, an editor's agent is still refused an admin command
  await allowAdmin(alice);
  expect((await send(alice, `call ${Admin.id} {}`)).at(-1)?.text).toContain("administered");
  expect((await send(bob, `call ${Admin.id} {}`)).at(-1)?.text).toMatch(
    /failed: bob may not run org.example.guarded\/admin/,
  );
});
