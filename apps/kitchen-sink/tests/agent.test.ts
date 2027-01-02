// Use cases of docs/use-cases.md carried out by an agent from outside, through nothing but MCP: no
// page is open, and what a command asks goes back to its client, where a person answers. Each ends
// with its "Done when". It holds the steps still, with no model: that an agent could do them.

import { localHost } from "@statewalker/core.host.node";
import { toolName } from "@statewalker/core.sdk";
import { afterAll, beforeAll, expect, test } from "vitest";
import { kitchenSinkApp } from "../application.ts";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: the tools' answers, as JSON
type Json = any;

const V = "2026-07-28";
const RT = "alice/kitchen-sink";
const h = localHost(catalog);
let token = "";
/** What the person was asked, in order; they agree to everything. */
let asked: string[] = [];

beforeAll(async () => {
  token = await h.login("alice");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: kitchenSinkApp.id,
    mounts: ["notes"],
  });
}, 60_000);
afterAll(() => h.sleep());

async function rpc(method: string, params: Json = {}, query = ""): Promise<Json> {
  const res = await h.fetch(
    new Request(`http://local/runtimes/${RT}/mcp${query}`, {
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
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": V,
            "io.modelcontextprotocol/clientInfo": { name: "agent", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
          },
        },
      }),
    }),
  );
  const { result, error } = (await res.json()) as Json;
  if (error) throw new Error(`${method} ${params.name ?? ""}: ${error.message}`);
  return result;
}

/** Calls the tool of command `id` as an MCP client does, its person agreeing to what it asks. */
const call = (id: string, args: Json = {}) => callTool(toolName(id), args, id);
async function callTool(name: string, args: Json, id = name): Promise<Json> {
  const given = { name, arguments: args };
  let reply = await rpc("tools/call", given);
  while (reply.resultType === "input_required") {
    const questions = Object.entries(reply.inputRequests) as [string, Json][];
    asked.push(...questions.map(([, q]) => q.params.message as string));
    reply = await rpc("tools/call", {
      ...given,
      inputResponses: Object.fromEntries(
        questions.map(([key]) => [key, { action: "accept", content: {} }]),
      ),
      requestState: reply.requestState,
    });
  }
  if (reply.isError) throw new Error(`${id}: ${reply.content[0].text}`);
  const { structuredContent: value } = reply;
  return value && Object.keys(value).join() === "result" ? value.result : value;
}

/** Reads until `ok`, for what goes on in the background. */
async function until(read: () => Promise<Json>, ok: (v: Json) => boolean): Promise<Json> {
  for (let i = 0; i < 100; i++) {
    const v = await read();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`still not so: ${JSON.stringify(await read())}`);
}

const write = (uri: string, text: string) => call("system.files/write", { uri, text });

test("before its first call: how things work here, and tools that say what they do", async () => {
  const { instructions } = await rpc("server/discover");
  expect(instructions).toContain("resource://<storage>/<path>");
  const { tools } = await rpc("tools/list", {}, "?tools=all");
  expect(tools.length).toBeGreaterThan(150);
  const mute = tools.filter(
    (t: Json) => t.description.replace(/ ?Errors: .*/s, "") === (t.title ?? t.name),
  );
  expect(mute.map((t: Json) => t.name)).toEqual([]);
});

test("its tool list is short, and what is not in it is found and run", async () => {
  const { tools } = await rpc("tools/list");
  const { instructions } = await rpc("server/discover");
  // about four letters a token: with what it is told, well below the 10,000 tokens of platform#906
  expect((JSON.stringify(tools).length + instructions.length) / 4).toBeLessThan(8_000);
  const names: string[] = tools.map((t: Json) => t.name);
  const find = async (args: Json) =>
    (await callTool(toolName("org.statewalker.search/find-commands"), args)).commands;
  const run = (command: string, args: Json) => callTool("run_command", { command, args });
  /** The command it finds by some words, as an agent reads the answer. */
  const found = async (query: string, id: string) => {
    const c = (await find({ query })).find((c: Json) => c.id === id);
    expect(c?.input, `${id} by "${query}"`).toBeTruthy();
    return id;
  };
  expect(names).toContain("run_command");
  expect(names).not.toContain(toolName("system.files/rename"));
  const uri = "resource://notes/found/plan.md";
  await callTool(toolName("system.files/write"), { uri, text: "# Plan\n" });
  await run(await found("rename a file", "system.files/rename"), { uri, name: "done.md" });
  asked = [];
  await run(await found("delete a file", "system.files/delete"), { uri: "resource://notes/found" });
  // its person is asked about the command itself
  expect(asked[0]).toContain('run "Delete"');
  expect(await run("system.files/stat", { uri: "resource://notes/found" })).toMatchObject({
    exists: false,
  });
  // its person may choose the long list for those that say nothing
  const setting = { key: "org.statewalker.assistant/outside-tools", scope: "user" };
  const choose = (value: string) =>
    h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: RT,
          args: ["system.workbench/set-setting", { ...setting, value }],
        }),
      }),
    );
  await choose("all");
  expect((await rpc("tools/list")).tools.length).toBeGreaterThan(150);
  expect((await rpc("tools/list", {}, "?tools=find")).tools.length).toBe(tools.length);
  await choose("find");
  // what an outside agent can't run is neither found nor run
  const all = (await rpc("tools/list", {}, "?tools=all")).tools.map((t: Json) => t.name);
  for (const c of await find({ category: "Assistant", limit: 50 }))
    expect(all).toContain(toolName(c.id));
  await expect(run("org.statewalker.assistant/undo-run", { by: "x", mark: "y" })).rejects.toThrow(
    "No command",
  );
  await expect(callTool("run_command", { id: "system.files/stat" })).rejects.toThrow(
    "run_command takes",
  );
});

test("S1: the help answers how something is done", async () => {
  const { pages } = await call("system.help/find", { query: "compare two versions of a file" });
  expect(pages.length).toBeGreaterThan(0);
});

test("S3: files are made, renamed, found and deleted, the deletion to the trash once the person said yes", async () => {
  await write("resource://notes/trip/plan.md", "# Trip\n\nThe roof garden in Lyon.\n");
  await call("system.files/rename", { uri: "resource://notes/trip/plan.md", name: "lyon.md" });
  expect((await call("system.files/read", { uri: "resource://notes/trip/lyon.md" })).text).toMatch(
    /roof garden/,
  );
  asked = [];
  const { trashed } = await call("system.files/delete", { uri: "resource://notes/trip" });
  expect(asked).toEqual([
    expect.stringContaining('run "Delete"'),
    expect.stringContaining("It stays in the trash for 30 days"),
  ]);
  expect(trashed).toHaveLength(1);
  expect(await call("system.files/stat", { uri: "resource://notes/trip" })).toMatchObject({
    exists: false,
  });
});

test("D5: a todo is added and finished", async () => {
  await call("org.statewalker.todos/add", { text: "Order the windows" });
  await call("org.statewalker.todos/finish", { text: "Order the windows" });
  expect(await call("org.statewalker.todos/list")).toEqual({
    items: [],
    done: ["Order the windows"],
  });
});

test("K3: a process asks, is answered by what its request says, and another one is cancelled", async () => {
  const P = "org.statewalker.fsm-process";
  const request = (run: string, key: string) =>
    until(
      async () =>
        (await call(`${P}/runs`))
          .find((r: Json) => r.run === run)
          ?.requests.find((q: Json) => q.key === key),
      (q) => !!q,
    );
  const { run } = await call(`${P}/start`, {
    process: "LeaveRequest",
    params: { employee: "Bob" },
  });
  const first = await request(run, "request");
  expect(first.schema.required).toEqual(["start", "days", "type"]);
  await expect(call(`${P}/answer`, { run, key: "request", value: { days: 3 } })).rejects.toThrow(
    /does not fit/,
  );
  await call(`${P}/answer`, {
    run,
    key: "request",
    value: { start: "2027-02-01", days: 3, type: "vacation" },
  });
  const approval = await request(run, "approval");
  expect(approval.schema.properties.decision.enum).toContain("approve");
  await call(`${P}/answer`, { run, key: "approval", value: { decision: "approve" } });
  const other = await call(`${P}/start`, { process: "Expense" });
  await call(`${P}/cancel`, { run: other.run });
  const runs = await until(
    () => call(`${P}/runs`),
    (all) => all.every((r: Json) => !r.live),
  );
  expect(runs.map((r: Json) => r.status).sort()).toEqual(["cancelled", "completed"]);
});

test("a file changed on both sides of a synchronization gets the version the person keeps", async () => {
  const S = "org.statewalker.folder-sync";
  const [a, b] = ["resource://notes/here", "resource://notes/there"];
  await write(`${a}/budget.csv`, "what,amount\nroof,100\n");
  await write(`${b}/budget.csv`, "what,amount\nroof,120\n");
  await call(`${S}/pair`, { a, b });
  await until(
    () => call(`${S}/list`),
    ({ pairs }) => pairs[0].conflicts.includes("budget.csv"),
  );
  await call(`${S}/resolve`, { uri: `${a}/budget.csv`, keep: "other" });
  await until(
    () => call("system.files/read", { uri: `${a}/budget.csv` }),
    ({ text }) => text.includes("120"),
  );
});
