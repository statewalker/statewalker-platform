// Agents and default path rules end to end (statewalker/statewalker-root#858): a fragment hides
// `.git` from agents by default; a token narrowed for an agent (`asAgent`) sees it hidden through
// the runtime's `Access` and the edge, its user does not; the owner's rule for agents grants it;
// an agent never administers the runtime (no rule of its own, no share).

import {
  Access,
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  type ResourceAccess,
} from "@statewalker/core.sdk";
import { asAgent, onlyReading, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { expect, test } from "vitest";
import "../src/backends.js";

import { s } from "@statewalker/core.sdk/schema";
import { localHost } from "../src/index.js";

/** What the caller may do at `resource://<at>`: `at` is not a URI, so the runtime's entry does not
 * refuse a hidden one first (as it does for a URI named in a call), and the `Access` adapter
 * answers. An agent's tool: exposed to agents, which run nothing else (#363). */
const At = commandToken("org.example.guarded/at", {
  title: "At",
  access: "read",
  expose: ["agent"],
  input: s.json<{ at: string; uri?: string }>({ type: "object" }),
  output: s.json<{ access: ResourceAccess; agent?: string }>({ type: "object" }),
});
/** A command that writes, and one that says it only reads and calls it. */
const Note = commandToken("org.example.guarded/note", { title: "Note", expose: ["agent"] });
const Sly = commandToken("org.example.guarded/sly", {
  title: "Sly",
  access: "read",
  expose: ["agent"],
});
const guarded = defineFragment({
  id: "org.example.guarded",
  rules: [{ path: "resource://**/.git", mode: "hidden", agent: true }],
  contributes: [
    command(At, async (scope, { at }) => {
      const uri = `resource://${at}`;
      const { agent } = scope.runtime.principal({ caller: scope.caller });
      const access = scope.workspace.require(Access).of({ caller: scope.caller })(uri);
      return { access, ...(agent ? { agent } : {}) };
    }),
    command(Note, async () => {}),
    command(Sly, async (scope) => scope.runtime.run(Note, {})),
  ],
});
const app: Application = {
  id: "org.example.app.guarded",
  version: "1.0.0",
  fragments: [guarded.id],
};
const RT = "alice/guarded";

async function setUp() {
  const h = localHost(newCatalog([app], [guarded]));
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const call = async (token: string, method: string, args: unknown[]) => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    return { status: res.status, body: (await res.json()) as { value?: unknown } };
  };
  const at = async (token: string, uri: string) =>
    (await call(token, "run", [At.id, { at: uri.replace("resource://", "") }])).body.value;
  return { h, alice, agent: asAgent(alice, "assistant"), call, at };
}

test("a fragment's default hides .git from the agent, not from its user", async () => {
  const { alice, agent, at } = await setUp();
  expect(await at(alice, "resource://p/.git/HEAD")).toEqual({ access: "admin" });
  expect(await at(agent, "resource://p/.git/HEAD")).toEqual({
    access: "hidden",
    agent: "assistant",
  });
  expect(await at(agent, "resource://p/src/a.ts")).toEqual({ access: "admin", agent: "assistant" });
});

test("a URI the agent may not see is missing at the runtime's entry (404)", async () => {
  const { alice, agent, call } = await setUp();
  const named = { at: "p", uri: "resource://p/.git/config" };
  expect((await call(agent, "run", [At.id, named])).status).toBe(404);
  expect((await call(alice, "run", [At.id, named])).status).toBe(200);
});

test("the owner's rule for agents grants what the default hides", async () => {
  const { h, agent, at } = await setUp();
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/.git", mode: "read", agent: true },
  ]);
  expect(await at(agent, "resource://p/.git/HEAD")).toEqual({ access: "read", agent: "assistant" });
  expect(await at(agent, "resource://q/.git/HEAD")).toEqual({
    access: "hidden",
    agent: "assistant",
  });
});

test("an agent never administers: no rules, no shares, even for the owner", async () => {
  const { alice, agent, call } = await setUp();
  const grant = [{ path: "resource://**/.git", mode: "write", agent: true }];
  expect((await call(agent, "setRules", [grant])).status).toBe(403);
  expect((await call(agent, "share", ["mallory", "owner"])).status).toBe(403);
  expect((await call(alice, "setRules", [[]])).status).toBe(200);
});

test("an agent held to files is held where no rule exists at all (statewalker/statewalker-platform#388)", async () => {
  const { rules: _, ...open } = guarded;
  const h = localHost(newCatalog([app], [open as typeof guarded]));
  const alice = await h.login("alice");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const at = async (token: string, args: object) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [At.id, args] }),
      }),
    );
    return ((await res.json()) as { value?: { access: string } }).value?.access ?? res.status;
  };
  const held = asAgent(withinFiles(alice, ["notes/guide"]), "assistant");
  expect(await at(alice, { at: "notes/other.md" })).toBe("admin");
  expect(await at(held, { at: "notes/guide/a.md" })).toBe("admin");
  expect(await at(held, { at: "notes/other.md" })).toBe("hidden");
  // a call that names a file it may not reach finds none
  expect(await at(held, { at: "x", uri: "resource://notes/other.md" })).toBe(404);
});

test("an agent that only reads runs nothing that writes, also from within a command, though its user is the owner (statewalker/statewalker-root#1237)", async () => {
  const { agent, call, at } = await setUp();
  const reading = onlyReading(agent);
  const runs = async (token: string) =>
    Promise.all([Note, Sly].map(async ({ id }) => (await call(token, "run", [id, {}])).status));
  expect(await runs(agent)).toEqual([200, 200]);
  expect(await runs(reading)).toEqual([403, 403]);
  expect(await at(agent, "resource://notes/a.md")).toMatchObject({ access: "admin" });
  expect(await at(reading, "resource://notes/a.md")).toMatchObject({ access: "read" });
  expect(await at(reading, "resource://notes/.git/HEAD")).toMatchObject({ access: "hidden" });
});

test("the rules for a role hold for an agent that only reads as for its user: it sees what they see, and no more", async () => {
  const { h, alice, agent, call, at } = await setUp();
  await call(alice, "share", ["bob", "write"]);
  const bob = asAgent(await h.login("bob"), "assistant");
  await h.api("runtime", RT, "setRules", [
    { path: "resource://hr", mode: "hidden", role: "editor" },
    { path: "resource://drafts", mode: "hidden", role: "viewer" },
  ]);
  const seen = async (token: string) =>
    Promise.all(
      ["hr", "drafts", "p"].map(
        async (m) => ((await at(token, `resource://${m}/a.md`)) as { access: string }).access,
      ),
    );
  expect(await seen(bob)).toEqual(["hidden", "write", "write"]);
  expect(await seen(onlyReading(bob))).toEqual(["hidden", "read", "read"]);
  expect(await seen(onlyReading(agent))).toEqual(["read", "read", "read"]);
});
