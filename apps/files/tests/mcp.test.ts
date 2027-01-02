// N2 (the consolidated spec's §13): a runtime's `mcp`-exposed commands as MCP tools at
// /mcp/<user>/<name>, called by the official MCP client (v2, pinned to MCP 2026-07-28:
// statewalker/statewalker-root#921) with an agent's attenuated token.

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Subscriber } from "@statewalker/core.host/testing";
import { localHost } from "@statewalker/core.host.node";
import { attenuate } from "@statewalker/core.sdk/access/tokens";
import { ShowExplorer } from "@statewalker/system.explorer/api";
import { WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: tool results are JSON
type Json = any;
const RT = "alice/files";

async function setup() {
  const h = localHost(catalog, { debug: true });
  const alice = await h.login("alice");
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: "resource://notes/a.md", text: "# A" });
  const client = async (token: string) => {
    const c = new Client(
      { name: "test-agent", version: "1.0.0" },
      { versionNegotiation: { mode: { pin: "2026-07-28" } } },
    );
    await c.connect(
      new StreamableHTTPClientTransport(new URL(`http://local/mcp/${RT}`), {
        fetch: (url, init) => h.fetch(new Request(url, init)),
        requestInit: { headers: { authorization: `Bearer ${token}` } },
      }),
    );
    return c;
  };
  return { h, alice, run, client };
}

const json = (result: Json) => JSON.parse(result.content[0].text);

test("an MCP client lists the mcp tools, with schemas, and runs them; a page sees the result", async () => {
  const { h, alice, run, client } = await setup();
  const mcp = await client(alice);
  const { tools } = await mcp.listTools();
  const names = tools.map((t) => t.name);
  for (const name of [
    "system_files__list",
    "system_files__read",
    "system_files__write",
    "system_files__new-file",
  ])
    expect(names).toContain(name);
  expect(names).not.toContain("system_explorer__show-explorer"); // no mcp exposure
  for (const tool of tools) expect(tool.inputSchema.type).toBe("object");
  expect(tools.find((t) => t.name === "system_files__read")?.inputSchema.required).toEqual(["uri"]);

  const listed = json(
    await mcp.callTool({ name: "system_files__list", arguments: { uri: "resource://notes" } }),
  );
  expect(listed.entries.map((e: Json) => e.name)).toEqual(["a.md"]);
  const read = json(
    await mcp.callTool({ name: "system_files__read", arguments: { uri: "resource://notes/a.md" } }),
  );
  expect(read.text).toBe("# A");

  // a page connected meanwhile shows the new file
  const tab = new Subscriber("tab", h.connect(RT));
  await run(ShowExplorer, {});
  await tab.until(() => tab.model("explorer")?.rows);
  const made = await mcp.callTool({
    name: "system_files__new-file",
    arguments: { uri: "resource://notes", name: "b.md" },
  });
  expect(made.isError).toBeFalsy();
  await tab.until(() =>
    tab.model("explorer").rows.some((r: Json) => r.uri === "resource://notes/b.md"),
  );
  await mcp.callTool({
    name: "system_files__write",
    arguments: { uri: "resource://notes/b.md", text: "# B" },
  });
  expect(
    json(
      await mcp.callTool({
        name: "system_files__read",
        arguments: { uri: "resource://notes/b.md" },
      }),
    ).text,
  ).toBe("# B");
  await mcp.close();
  h.sleep();
});

test("a command without mcp exposure is refused by name; wrong arguments before run", async () => {
  const { alice, client } = await setup();
  const mcp = await client(alice);
  await expect(
    mcp.callTool({ name: "system_explorer__show-explorer", arguments: {} }),
  ).rejects.toThrow(/Unknown tool/);
  const wrong = await mcp.callTool({ name: "system_files__read", arguments: { path: "a.md" } });
  expect(wrong.isError).toBe(true);
  expect((wrong.content as Json)[0].text).toMatch(/uri/);
  const typed = await mcp.callTool({ name: "system_files__read", arguments: { uri: 42 } });
  expect(typed.isError).toBe(true);
});

test("a deletion asks a person: with no page connected it fails, also with confirm: false", async () => {
  const { h, alice, client } = await setup();
  const mcp = await client(alice);
  const asked = await mcp.callTool({
    name: "system_files__delete",
    arguments: { uri: "resource://notes/a.md", confirm: true },
  });
  expect(asked.isError).toBe(true);
  // the answer says what to do next
  expect((asked.content as Json)[0].text).toMatch(/nothing was changed.*Open the application/);
  const call = {
    name: "system_files__delete",
    arguments: { uri: "resource://notes/a.md", confirm: false },
  };
  expect((await mcp.callTool(call)).isError).toBe(true);
  // the person's page is asked, and waited for
  const tab = new Subscriber("alice", await h.connectWith(alice, RT));
  const deleting = mcp.callTool(call);
  const dialog = () => tab.model("workbench")?.dialog;
  await tab.until(() => dialog());
  await tab.act("workbench", "answer", { id: dialog().id, choice: "delete" });
  expect(json(await deleting).deleted).toEqual(["resource://notes/a.md"]);
});

test("tool calls carry the agent's token: N1's checks apply", async () => {
  const { h, alice, client } = await setup();
  // no token: the edge refuses the connection
  await expect(client("")).rejects.toThrow();
  // read-only agent: lists tools, reads, cannot write
  const agent = attenuate(
    alice,
    'check if operation("tools") or operation("run"), command($c), class($c, "read"), exposed($c, "mcp");',
  );
  const mcp = await client(agent);
  expect((await mcp.listTools()).tools.length).toBeGreaterThan(0);
  const read = await mcp.callTool({
    name: "system_files__read",
    arguments: { uri: "resource://notes/a.md" },
  });
  expect(read.isError).toBeFalsy();
  const write = await mcp.callTool({
    name: "system_files__write",
    arguments: { uri: "resource://notes/a.md", text: "x" },
  });
  expect(write.isError).toBe(true);
  expect((write.content as Json)[0].text).toMatch(/may not/);
  // Bob, not shared: refused
  const bob = await client(await h.login("bob"));
  const refused = await bob.callTool({ name: "system_files__list", arguments: {} });
  expect(refused.isError).toBe(true);
});

test("an agent with no page creates, renames, duplicates, moves and copies (apps/files' agent tools)", async () => {
  const { alice, client } = await setup();
  const mcp = await client(alice);
  const names = (await mcp.listTools()).tools.map((t) => t.name);
  for (const op of ["new-folder", "rename", "duplicate", "move", "copy-to", "move-to"])
    expect(names).toContain(`system_files__${op}`);
  const call = async (op: string, args: Record<string, unknown>) => {
    const result = await mcp.callTool({ name: `system_files__${op}`, arguments: args });
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
    return json(result);
  };
  const list = async (uri: string) =>
    (await call("list", { uri })).entries.map((e: Json) => e.name).sort();

  expect((await call("new-folder", { uri: "resource://notes", name: "docs" })).uri).toBe(
    "resource://notes/docs",
  );
  expect((await call("rename", { uri: "resource://notes/a.md", name: "b.md" })).uri).toBe(
    "resource://notes/b.md",
  );
  const copy = (await call("duplicate", { uri: "resource://notes/b.md" })).uri;
  expect(await list("resource://notes")).toEqual(["b.md", "docs", copy.split("/").pop()].sort());
  await call("move", { from: copy, to: "resource://notes/docs" });
  await call("copy-to", { from: ["resource://notes/b.md"], to: "resource://notes/docs" });
  await call("new-folder", { uri: "resource://notes", name: "archive" });
  await call("move-to", { from: ["resource://notes/b.md"], to: "resource://notes/archive" });
  expect(await list("resource://notes")).toEqual(["archive", "docs"]);
  expect(await list("resource://notes/archive")).toEqual(["b.md"]);
  expect((await list("resource://notes/docs")).length).toBe(2);
  // without a name, rename and new-folder would ask: refused with no page, as delete is
  const asked = await mcp.callTool({
    name: "system_files__rename",
    arguments: { uri: "resource://notes/archive/b.md" },
  });
  expect(asked.isError).toBe(true);
  await mcp.close();
});
