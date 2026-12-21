// A tool's questions as input requests (ADR agent-and-ui-protocols, decision 9;
// statewalker/statewalker-root#921): the runtime's `tool` runs a call whose caller answers in band
// (an MCP client with elicitation). A question it has no answer for ends the run with the
// questions and a signed state; the caller asks its person and calls again with the answers and
// the state, and the run starts over with them. The state carries the earlier answers, so a call
// asks again only what it has not been told; it is bound to its user, its tool and arguments, and
// expires. Answers come only to questions the state says were asked. The workspace's `AgentGate`
// runs before every tool call with the same channel (an approval under Ask).

import {
  AgentGate,
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  provide,
  type QuestionAnswer,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { afterEach, expect, test, vi } from "vitest";
import { localHost } from "../src/index.js";

const Greet = commandToken("org.example.asking/greet", {
  title: "Greet",
  access: "read",
  expose: ["mcp"],
  input: s.json<Record<string, never>>({ type: "object" }),
});
const Twice = commandToken("org.example.asking/twice", {
  title: "Twice",
  access: "read",
  expose: ["mcp"],
  input: s.json<Record<string, never>>({ type: "object" }),
});
const Add = commandToken("org.example.asking/add", {
  title: "Add",
  expose: ["mcp"],
  input: s.json<{ n: number }>({
    type: "object",
    properties: { n: { type: "number" } },
    required: ["n"],
    additionalProperties: false,
  }),
});
let total = 0;
const asking = defineFragment({
  id: "org.example.asking",
  contributes: [
    command(Greet, async (scope) => {
      if (!scope.ask) return "nobody to ask";
      const a = await scope.ask({ title: "Name", message: "Your name?", fields: ["name"] });
      return a.accepted ? `Hello ${a.values.name}` : "declined";
    }),
    command(Twice, async (scope) => {
      const ask = scope.ask;
      if (!ask) return "nobody to ask";
      const first = await ask({ title: "First", message: "First name?", fields: ["first"] });
      const last = await ask({ title: "Last", message: "Last name?", fields: ["last"] });
      return [first, last].map((a) => (a.accepted ? Object.values(a.values)[0] : "-")).join(" ");
    }),
    command(Add, async (_scope, { n }) => {
      total += n;
      return total;
    }),
    // the gate: a write asks its approval in band, when it can
    provide(AgentGate, {
      level: "workspace",
      create: () => ({
        async pass(scope, c) {
          if (c.access !== "write" || !scope.ask) return;
          const a = await scope.ask({ title: `Allow ${c.id}?`, message: "An agent asks." });
          if (!a.accepted) throw new Error(`You denied ${c.id}`);
        },
      }),
    }),
  ],
});
const app: Application = { id: "org.example.app.asking", version: "1.0.0", fragments: [asking.id] };
const RT = "alice/asking";
const toolName = (id: string) => id.replace(/\./g, "_").replace("/", "__");

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

async function setUp() {
  total = 0;
  const h = localHost(newCatalog([app], [asking]));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  await h.api("runtime", RT, "share", "bob", "read");
  /** The runtime's `tool`, through the edge's JSON API, as `token`. */
  const tool = async (token: string, id: string, args: object, input?: object) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/tool", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args: [toolName(id), args, ...(input ? [input] : [])] }),
      }),
    );
    const body = (await res.json()) as {
      value?: Json;
      error?: { code: string; message: string; data?: unknown };
    };
    return { status: res.status, value: body.value, error: body.error?.message };
  };
  return { alice, bob, tool };
}

const yes = (values: Record<string, string> = {}): QuestionAnswer => ({ accepted: true, values });

afterEach(() => vi.restoreAllMocks());

test("a caller that cannot answer in band: no channel, the command asks elsewhere", async () => {
  const { alice, tool } = await setUp();
  expect(await tool(alice, Greet.id, {})).toMatchObject({
    status: 200,
    value: { result: "nobody to ask" },
  });
});

test("a question ends the run with an input request; the answer and the state complete it", async () => {
  const { alice, tool } = await setUp();
  const first = await tool(alice, Greet.id, {}, {});
  expect(first.status).toBe(200);
  const { asks, state } = first.value;
  expect(Object.values(asks)).toEqual([{ title: "Name", message: "Your name?", fields: ["name"] }]);
  expect(typeof state).toBe("string");
  const key = Object.keys(asks)[0] as string;
  const done = await tool(alice, Greet.id, {}, { answers: { [key]: yes({ name: "Ada" }) }, state });
  expect(done.value).toEqual({ result: "Hello Ada" });
  const fresh = (await tool(alice, Greet.id, {}, {})).value.state;
  const declined = await tool(
    alice,
    Greet.id,
    {},
    { answers: { [key]: { accepted: false } }, state: fresh },
  );
  expect(declined.value).toEqual({ result: "declined" });
});

test("the state carries earlier answers: each round asks only what is new", async () => {
  const { alice, tool } = await setUp();
  const r1 = (await tool(alice, Twice.id, {}, {})).value;
  const k1 = Object.keys(r1.asks)[0] as string;
  const r2 = (
    await tool(alice, Twice.id, {}, { answers: { [k1]: yes({ first: "Ada" }) }, state: r1.state })
  ).value;
  expect(Object.values(r2.asks)).toEqual([
    { title: "Last", message: "Last name?", fields: ["last"] },
  ]);
  const k2 = Object.keys(r2.asks)[0] as string;
  expect(k2).not.toBe(k1);
  // the second retry answers the second question alone: the first comes from the state
  const r3 = await tool(
    alice,
    Twice.id,
    {},
    { answers: { [k2]: yes({ last: "Lovelace" }) }, state: r2.state },
  );
  expect(r3.value).toEqual({ result: "Ada Lovelace" });
});

test("answers nobody asked for are ignored; a forged, foreign or expired state is refused", async () => {
  const { alice, bob, tool } = await setUp();
  // unsolicited: without a state, the question is asked all the same
  const guessed = await tool(alice, Greet.id, {}, { answers: { q1: yes({ name: "Eve" }) } });
  expect(guessed.value.asks).toBeDefined();
  const { asks, state } = guessed.value;
  const key = Object.keys(asks)[0] as string;
  const answers = { [key]: yes({ name: "Ada" }) };
  // a state whose payload changed
  const [payload, mac] = String(state).split(".");
  const forged = `${Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(String(payload), "base64url").toString()), x: 1 }),
  ).toString("base64url")}.${mac}`;
  expect((await tool(alice, Greet.id, {}, { answers, state: forged })).status).toBe(400);
  expect((await tool(alice, Greet.id, {}, { answers, state: "nonsense" })).status).toBe(400);
  // another tool, other arguments, another user
  expect((await tool(alice, Twice.id, {}, { answers, state })).status).toBe(400);
  expect((await tool(alice, Add.id, { n: 1 }, { answers, state })).status).toBe(400);
  expect((await tool(bob, Greet.id, {}, { answers, state })).status).toBe(400);
  // later than its life
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 11 * 60 * 1000); // past the state's 10 minutes;
  expect((await tool(alice, Greet.id, {}, { answers, state })).status).toBe(400);
});

test("the gate runs before a tool: an approval asked in band, then the call or its refusal", async () => {
  const { alice, tool } = await setUp();
  // with no channel, the gate lets it run (the stand-in gate asks only in band)
  expect((await tool(alice, Add.id, { n: 1 })).value).toEqual({ result: 1 });
  const asked = (await tool(alice, Add.id, { n: 2 }, {})).value;
  expect(Object.values(asked.asks)).toEqual([
    { title: `Allow ${Add.id}?`, message: "An agent asks." },
  ]);
  expect(total).toBe(1); // nothing ran yet
  const key = Object.keys(asked.asks)[0] as string;
  const denied = await tool(
    alice,
    Add.id,
    { n: 2 },
    { answers: { [key]: { accepted: false } }, state: asked.state },
  );
  expect(denied.status).not.toBe(200);
  expect(denied.error).toMatch(/denied/);
  expect(total).toBe(1);
  // a state is used once: the denied round's state does not come back as an allowed one
  const reused = await tool(
    alice,
    Add.id,
    { n: 2 },
    { answers: { [key]: yes() }, state: asked.state },
  );
  expect(reused.status).toBe(400);
  expect(total).toBe(1);
  const again = (await tool(alice, Add.id, { n: 2 }, {})).value;
  const allowed = await tool(
    alice,
    Add.id,
    { n: 2 },
    { answers: { [key]: yes() }, state: again.state },
  );
  expect(allowed.value).toEqual({ result: 3 });
  // one approval runs the write once: the same retry sent again is refused
  const replayed = await tool(
    alice,
    Add.id,
    { n: 2 },
    { answers: { [key]: yes() }, state: again.state },
  );
  expect(replayed.status).toBe(400);
  expect(total).toBe(3);
});
