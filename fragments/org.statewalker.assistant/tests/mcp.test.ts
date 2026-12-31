// ask-user and approvals under Ask over MCP (ADR agent-and-ui-protocols, decision 9;
// statewalker/statewalker-root#921): an MCP 2026-07-28 client that takes elicitations is asked in
// band, through input requests, not on a page. An `ask-user` call comes back `input_required`
// with the question as an `elicitation/create` form; the retry with the answer completes it. A
// write the user's policy holds under Ask asks its approval the same way, and runs only once it is
// accepted; a blocked one is refused without asking. Shown on the wire, then with the official
// client, which answers input requests through its elicitation handler.

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import {
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  forward,
  provide,
  type ServerContext,
  toolName,
  withServer,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import agentsRuntime from "@statewalker/system.agents";
import agentsPackage from "@statewalker/system.agents/package.json" with { type: "json" };
import { server as agentsServer } from "@statewalker/system.agents/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { CallPreview, SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ASK_FIRST, AskUser } from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const assistant = await fragmentPackage(new URL("..", import.meta.url));

// system.agents' halves are built apart: its runtime half, its server part, its version
const agents = withServer(agentsRuntime, agentsServer, { version: agentsPackage.version });

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const V = "2026-07-28";

// ---- the test's notebook: an agent's read and write --------------------------------------------
const NB = "org.example.notebook";
const ListNotes = commandToken(`${NB}/list`, {
  title: "List",
  access: "read",
  expose: ["agent", "mcp"],
  input: s.json<Record<string, never>>({
    type: "object",
    properties: {},
    additionalProperties: false,
  }),
  output: s.json<{ items: string[] }>({ type: "object" }),
});
const AddNote = commandToken(`${NB}/add`, {
  title: "Add",
  expose: ["agent", "mcp"],
  input: s.json<{ text: string }>({
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
    additionalProperties: false,
  }),
  output: s.json<{ items: string[] }>({ type: "object" }),
});
/** A write whose approval shows what it would change. */
const Rename = commandToken(`${NB}/rename`, {
  title: "Rename",
  expose: ["agent", "mcp"],
  input: s.json<{ to: string }>({ type: "object", properties: { to: { type: "string" } } }),
  output: s.json<{ to: string }>({ type: "object" }),
});
/** What goes on by itself afterwards: never unasked. */
const Repeat = commandToken(`${NB}/repeat`, {
  title: "Repeat",
  tags: [ASK_FIRST],
  expose: ["agent", "mcp"],
  input: s.json<Record<string, never>>({ type: "object", additionalProperties: false }),
  output: s.json<{ items: string[] }>({ type: "object" }),
});
/** The notebook's stored state: its items. */
const notesState = { items: s.array(s.string(), { default: [] }) };
type NotesCtx = ServerContext<typeof notesState>;
const notesServer = defineServer(
  {
    list: ({ state }: NotesCtx): string[] => state.get("items"),
    add: ({ state }: NotesCtx, text: string): string[] => {
      const items = [...state.get("items"), text];
      state.put("items", items);
      return items;
    },
  },
  { state: notesState },
);
/** The notebook's gateway to its server part. */
const Notebook = adapterToken<{
  list(): Promise<string[]>;
  add(text: string): Promise<string[]>;
}>(`${NB}/notebook`);
const notebook = defineFragment({
  id: NB,
  server: notesServer,
  contributes: [
    adapter(Notebook, forward("list", "add")),
    command(ListNotes, async (ctx) => ({ items: await ctx.get(Notebook).list() })),
    command(Rename, async (_, { to }) => ({ to })),
    provide(CallPreview, {
      level: "workspace",
      create: () => ({
        command: Rename.id,
        async changes({ to }) {
          if (!to) throw new Error("A notebook has a name");
          return `- Notes\n+ ${to}`;
        },
      }),
    }),
    command(Repeat, async (ctx) => ({ items: await ctx.get(Notebook).add("again") })),
    command(AddNote, async (ctx, { text }) => ({ items: await ctx.get(Notebook).add(text) })),
  ],
});

const ELICITS: Json = { elicitation: { form: {} } };

async function setUp() {
  const app = await testApplication([l10n, workbench, agents, assistant, notebook as never]);
  const token = await app.host.login("test");
  const url = `http://local/runtimes/${app.runtime}/mcp`;
  let id = 0;
  /** One MCP request on the wire, from a client that takes form elicitations. */
  const rpc = async (method: string, params: Json = {}, capabilities: Json = ELICITS) => {
    const res = await app.host.fetch(
      new Request(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": V,
          "mcp-method": method,
          ...(params.name ? { "mcp-name": params.name } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: ++id,
          method,
          params: {
            ...params,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": V,
              "io.modelcontextprotocol/clientInfo": { name: "test-agent", version: "1.0.0" },
              "io.modelcontextprotocol/clientCapabilities": capabilities,
            },
          },
        }),
      }),
    );
    return ((await res.json()) as Json).result;
  };
  /** The official client, pinned to 2026-07-28, answering every elicitation with `answer`. */
  const client = async (answer: (message: string) => Json) => {
    const asked: string[] = [];
    const c = new Client(
      { name: "test-agent", version: "1.0.0" },
      {
        capabilities: { elicitation: { form: {} } },
        versionNegotiation: { mode: { pin: V } },
      },
    );
    c.setRequestHandler("elicitation/create", async (request: Json) => {
      asked.push(request.params.message);
      return answer(request.params.message);
    });
    await c.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        fetch: (u, init) => app.host.fetch(new Request(u, init)),
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    return { c, asked };
  };
  return { app, rpc, client };
}

const ASK = toolName(AskUser.id);
const ADD = toolName(AddNote.id);

test("on the wire: ask-user is an input request, and the retry with the answer completes it", async () => {
  const { app, rpc } = await setUp();
  const args = { title: "Your name", question: "What is your name?" };
  const first = await rpc("tools/call", { name: ASK, arguments: args });
  expect(first.resultType).toBe("input_required");
  const [key, request] = Object.entries(first.inputRequests)[0] as [string, Json];
  expect(request).toEqual({
    method: "elicitation/create",
    params: {
      mode: "form",
      message: "Your name: What is your name?",
      requestedSchema: {
        type: "object",
        properties: { answer: { type: "string", title: "answer" } },
        required: ["answer"],
      },
    },
  });
  const done = await rpc("tools/call", {
    name: ASK,
    arguments: args,
    inputResponses: { [key]: { action: "accept", content: { answer: "Ada" } } },
    requestState: first.requestState,
  });
  expect(done.resultType).toBe("complete");
  expect(done.structuredContent).toEqual({ answers: { answer: "Ada" } });
  const again = await rpc("tools/call", { name: ASK, arguments: args });
  const cancelled = await rpc("tools/call", {
    name: ASK,
    arguments: args,
    inputResponses: { [key]: { action: "cancel" } },
    requestState: again.requestState,
  });
  expect(cancelled.structuredContent).toEqual({ cancelled: true });
  app.sleep();
});

test("on the wire: a write under Ask asks its approval first, and runs only once it is accepted", async () => {
  const { app, rpc } = await setUp();
  const args = { text: "bread" };
  const first = await rpc("tools/call", { name: ADD, arguments: args });
  expect(first.resultType).toBe("input_required");
  const [key, request] = Object.entries(first.inputRequests)[0] as [string, Json];
  expect(request.params.message).toContain(`Allow ${AddNote.id}?`);
  expect(request.params.requestedSchema).toEqual({ type: "object", properties: {} });
  expect(await app.run(ListNotes)).toEqual({ items: [] }); // nothing ran
  const declined = await rpc("tools/call", {
    name: ADD,
    arguments: args,
    inputResponses: { [key]: { action: "decline" } },
    requestState: first.requestState,
  });
  expect(declined).toMatchObject({ resultType: "complete", isError: true });
  expect(declined.content[0].text).toMatch(/denied/i);
  expect(declined.structuredContent.code).toBe("denied");
  expect(await app.run(ListNotes)).toEqual({ items: [] });
  // the declined round's state is spent: asking again gives a new one
  const second = await rpc("tools/call", { name: ADD, arguments: args });
  const retry = {
    name: ADD,
    arguments: args,
    inputResponses: { [key]: { action: "accept", content: {} } },
    requestState: second.requestState,
  };
  const allowed = await rpc("tools/call", retry);
  expect(allowed.structuredContent).toEqual({ items: ["bread"] });
  // one approval, one write: the same retry sent again is refused
  expect(await rpc("tools/call", retry)).toBeUndefined(); // a JSON-RPC error, no result
  expect(await app.run(ListNotes)).toEqual({ items: ["bread"] });
  // an approval sent before it was asked counts for nothing: the call asks
  const eager = await rpc("tools/call", {
    name: ADD,
    arguments: { text: "cake" },
    inputResponses: { [key]: { action: "accept", content: {} } },
  });
  expect(eager.resultType).toBe("input_required");
  // reads run at once; a blocked level is refused without asking
  expect(
    (await rpc("tools/call", { name: toolName(ListNotes.id), arguments: {} })).structuredContent,
  ).toEqual({ items: ["bread"] });
  await app.run(SetSetting, { key: "org.statewalker.assistant/policy-write", value: "block" });
  const blocked = await rpc("tools/call", { name: ADD, arguments: { text: "x" } });
  expect(blocked).toMatchObject({ resultType: "complete", isError: true });
  expect(blocked.content[0].text).toMatch(/blocked/i);
  expect(await app.run(ListNotes)).toEqual({ items: ["bread"] });
  app.sleep();
});

test("on the wire: a write that nobody can approve says so, and is not told as a refusal", async () => {
  const { app, rpc } = await setUp();
  const call = () => rpc("tools/call", { name: ADD, arguments: { text: "bread" } }, {});
  const alone = await call();
  expect(alone).toMatchObject({ isError: true, structuredContent: { code: "nobody-to-ask" } });
  expect(alone.content[0].text).toMatch(/nobody could be asked.*Nothing ran.*open the application/);
  expect(await app.run(ListNotes)).toEqual({ items: [] });
  // with the policy that blocks, nobody is asked either, and the reason is another
  await app.run(SetSetting, {
    key: "org.statewalker.assistant/policy-write",
    value: "block",
    scope: "user",
  });
  expect((await call()).structuredContent.code).toBe("blocked");
  app.sleep();
});

test("on the wire: server/discover tells an outside agent how addresses and approvals work", async () => {
  const { app, rpc } = await setUp();
  const { instructions } = await rpc("server/discover");
  expect(instructions).toContain("resource://<storage>/<path>");
  expect(instructions).toContain("nobody-to-ask");
  app.sleep();
});

test("an approval shows what a call would change, and one that would fail is not asked for", async () => {
  const { app, rpc } = await setUp();
  const rename = (to: string) =>
    rpc("tools/call", { name: toolName(Rename.id), arguments: { to } });
  const [request] = Object.values((await rename("Plans")).inputRequests) as Json[];
  expect(request.params.message).toContain("The changes:\n- Notes\n+ Plans");
  const refused = await rename("");
  expect(refused).toMatchObject({ resultType: "complete", isError: true });
  expect(refused.content[0].text).toContain("A notebook has a name");
  app.sleep();
});

test("a choice for one command wins over its level; the workspace's can only be stricter", async () => {
  const { app, rpc } = await setUp();
  const add = async (text: string) => rpc("tools/call", { name: ADD, arguments: { text } });
  const POLICY = "org.statewalker.assistant";
  const key = `${POLICY}/policy-command-${AddNote.id.replace("/", ":")}`;
  const set = (key: string, value: string | null, scope: "user" | "workspace") =>
    app.run(SetSetting, { key, value, scope });

  // the workspace cannot allow what the owner's level asks about
  await set(key, "allow", "workspace");
  expect((await add("a")).resultType).toBe("input_required");
  await set(key, null, "workspace");
  // the owner can, for this command alone
  await set(key, "allow", "user");
  expect((await add("bread")).structuredContent).toEqual({ items: ["bread"] });
  // even where they block its level …
  await set(`${POLICY}/policy-write`, "block", "user");
  expect((await add("milk")).structuredContent).toEqual({ items: ["bread", "milk"] });
  // … and the workspace may still tighten it
  await set(key, "block", "workspace");
  expect((await add("x")).content[0].text).toMatch(/blocked/i);
  // "as its level" is no choice: the level decides again
  await set(key, null, "workspace");
  await set(key, "level", "user");
  expect((await add("x")).content[0].text).toMatch(/blocked/i);
  expect(await app.run(ListNotes)).toEqual({ items: ["bread", "milk"] });
  app.sleep();
});

test("a command that asks first asks where writes are allowed, unless the owner chose for it", async () => {
  const { app, rpc } = await setUp();
  const set = (key: string, value: string, scope: "user" | "workspace") =>
    app.run(SetSetting, { key: `org.statewalker.assistant/${key}`, value, scope });
  const repeat = () => rpc("tools/call", { name: toolName(Repeat.id), arguments: {} });
  await set("policy-write", "allow", "user");
  expect((await rpc("tools/call", { name: ADD, arguments: { text: "a" } })).isError).toBeFalsy();
  expect((await repeat()).resultType).toBe("input_required");
  const key = `policy-command-${NB}:repeat`;
  await set(key, "allow", "workspace");
  expect((await repeat()).resultType).toBe("input_required");
  await set(key, "allow", "user");
  expect((await repeat()).structuredContent).toEqual({ items: ["a", "again"] });
  await set("policy-write", "block", "user");
  await set(key, "level", "user");
  expect((await repeat()).content[0].text).toMatch(/blocked/i);
  app.sleep();
});

test("the official client: ask-user and an approval complete through its elicitation handler", async () => {
  const { app, client } = await setUp();
  const { c, asked } = await client((message) =>
    message.startsWith("Allow")
      ? { action: "accept", content: {} }
      : { action: "accept", content: { first: "Ada", last: "Lovelace" } },
  );
  const answered = await c.callTool({
    name: ASK,
    arguments: { title: "Who", question: "Your names?", fields: ["first", "last"] },
  });
  expect(answered.structuredContent).toEqual({ answers: { first: "Ada", last: "Lovelace" } });
  const added = await c.callTool({ name: ADD, arguments: { text: "milk" } });
  expect(added.structuredContent).toEqual({ items: ["milk"] });
  expect(asked).toEqual(["Who: Your names?", expect.stringContaining(`Allow ${AddNote.id}?`)]);
  await c.close();

  const { c: refusing } = await client(() => ({ action: "decline" }));
  const denied = await refusing.callTool({ name: ADD, arguments: { text: "tea" } });
  expect(denied.isError).toBe(true);
  expect(await app.run(ListNotes)).toEqual({ items: ["milk"] });
  await refusing.close();
  app.sleep();
});
