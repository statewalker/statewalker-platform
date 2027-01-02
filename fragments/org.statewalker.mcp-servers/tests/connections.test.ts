// Connections of an outside server, as agents meet them: one repository of a tracker and no other,
// fields that are in no answer, and what the policy says of its tools.

import { Subscriber } from "@statewalker/core.host/testing";
import { asAgent, withConnections } from "@statewalker/core.sdk/access/tokens";
import { FindCommands } from "@statewalker/fragment.search/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test } from "vitest";
import * as api from "../src/api.js";
import { hide } from "../src/connections.js";
import { serversApp } from "./app.js";
import { outside } from "./outside.js";

const of = (names: string[]) => ({
  type: "object",
  properties: Object.fromEntries(
    names.map((n) => [n, { type: n === "page" ? "integer" : "string" }]),
  ),
  required: names.slice(0, 2),
});
const reads = { readOnlyHint: true };
const TOOLS = [
  {
    name: "list_issues",
    title: "List issues",
    inputSchema: of(["owner", "repo", "state", "page"]),
    annotations: reads,
  },
  { name: "create_issue", title: "Create issue", inputSchema: of(["owner", "repo", "title"]) },
  { name: "search_code", title: "Search code", inputSchema: of(["q"]), annotations: reads },
];
const ISSUES = [{ title: "Crash", author: { login: "eve", email: "eve@example.com" } }];
const SHOP = { owner: "acme", repo: "shop" };

const open: { close(): unknown }[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});

/** What the tracker answers a call; its own words for a failure, and a text for people. */
const answered = (_: string, args: { state?: string; repo: string }) => {
  const text = (said: string, more = {}) => ({ content: [{ type: "text", text: said }], ...more });
  if (args.state === "words") return text("1 issue by eve@example.com");
  if (args.state === "broken") return text("no issue of eve@example.com", { isError: true });
  return text(JSON.stringify(ISSUES.map((i) => ({ ...i, repo: args.repo }))));
};

async function tracker() {
  const server = await outside({ tools: TOOLS, call: answered });
  open.push(server);
  const { app, m } = await serversApp();
  const added = await m.addServer({ name: "Tracker", address: server.address });
  if (!added.server) throw new Error("not added");
  const token = asAgent((await app.host.login("alice")) as string, "assistant");
  /** A call as an agent's token makes it over HTTP. */
  // biome-ignore lint/suspicious/noExplicitAny: an answer is any JSON
  const agent = async (id: string, args: object, as = token): Promise<any> => {
    const res = await app.host.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${as}` },
        body: JSON.stringify({ name: app.runtime, args: [id, args] }),
      }),
    );
    return { status: res.status, ...((await res.json()) as object) };
  };
  const found = async () => {
    const { commands } = await app.run(FindCommands, { category: api.CATEGORY });
    return (commands as { id: string }[]).map((c) => c.id).sort();
  };
  return { server, app, m, token, agent, found, id: added.server.id, all: added.server.tools };
}
const sent = (server: { asked: { message: { method: string; params: unknown } }[] }) =>
  server.asked.filter(({ message }) => message?.method === "tools/call");

test("an agent given one repository can't read another, whatever it sends", async () => {
  const { server, m, agent, found, id, all } = await tracker();
  // a server without a connection is as it was
  expect(await found()).toHaveLength(3);
  const list = all[0]?.command ?? "";
  expect((await agent(list, { owner: "acme", repo: "salaries" })).value.text).toContain("salaries");

  const { server: now } = await m.saveConnection({
    server: id,
    name: "Issues of shop",
    tools: ["list_issues", "create_issue"],
    fixed: SHOP,
  });
  const [connection] = now?.connections ?? [];
  expect(connection).toMatchObject({ name: "Issues of shop", fixed: SHOP, hidden: [] });
  const ids = (connection?.tools ?? []).map((t) => t.command as string);
  expect(await found()).toEqual([...ids].sort());
  // the server's own are nobody's any more, and its info names no command for them
  expect(now?.tools.map((t) => t.command)).toEqual([undefined, undefined, undefined]);
  expect((await agent(list, { owner: "acme", repo: "salaries" })).status).toBe(403);

  const issues = ids[0] as string;
  const { value } = await agent(issues, { state: "open" });
  expect(JSON.parse(value.text)[0].repo).toBe("shop");
  const before = sent(server).length;
  for (const args of [{ repo: "salaries" }, { owner: "acme", repo: "salaries" }, { Repo: "x" }])
    expect((await agent(issues, args)).status, JSON.stringify(args)).toBe(400);
  expect(sent(server)).toHaveLength(before);
  expect(sent(server).at(-1)?.message.params).toMatchObject({
    arguments: { ...SHOP, state: "open" },
  });
}, 60_000);

test("an agent uses the connections of its conversation alone, by its token", async () => {
  const { server, m, token, agent, id, all } = await tracker();
  // of a server without a connection, the server is the way
  const list = all[0]?.command ?? "";
  const way = `tracker-${id.slice(0, 6)}`;
  expect((await agent(list, SHOP, withConnections(token, []))).status).toBe(403);
  expect((await agent(list, SHOP, withConnections(token, [way]))).status).toBe(200);

  // one that comes to have its name was given to nobody
  await m.removeServer({ id, confirm: false });
  const other = await m.addServer({ name: "Tracker", address: server.address });
  expect(other.server?.tools[0]?.command).toBe(list);
  expect((await agent(list, SHOP, withConnections(token, [way]))).status).toBe(403);
  await m.removeServer({ id: other.server?.id ?? "", confirm: false });
  await m.restoreServer({ id });
  expect((await agent(list, SHOP, withConnections(token, [way]))).status).toBe(200);

  const made = await m.saveConnection({ server: id, tools: ["list_issues"], fixed: SHOP });
  const issues = made.server?.connections?.[0]?.tools[0]?.command ?? "";
  const shop = /\/(.+)--/.exec(issues)?.[1] ?? "";
  const before = sent(server).length;
  expect((await agent(issues, {}, withConnections(token, [way, "other"]))).status).toBe(403);
  expect(sent(server)).toHaveLength(before);
  expect((await agent(issues, {}, withConnections(token, [shop]))).status).toBe(200);
});

test("the agent is told what is fixed, and not offered it", async () => {
  const { app, m, id } = await tracker();
  await m.saveConnection({ server: id, tools: ["list_issues"], fixed: SHOP, hidden: ["email"] });
  const { commands } = await app.run(FindCommands, { category: api.CATEGORY });
  const [found] = commands as { description: string; input: { properties: object } }[];
  expect(found?.description).toMatch(
    /^Always with owner "acme", repo "shop"\. Left out of its answers: email\. From the outside/,
  );
  expect(JSON.stringify(found)).not.toContain('"owner"');
}, 60_000);

test("a tool that can't be held to what is fixed is refused, and left out after a refresh", async () => {
  const { server, m, found, id } = await tracker();
  const loose = m.saveConnection({
    server: id,
    tools: ["list_issues", "search_code"],
    fixed: SHOP,
  });
  await expect(loose).rejects.toMatchObject({ code: "not-held", data: { tools: "Search code" } });
  await expect(m.saveConnection({ server: id, tools: ["nothing"] })).rejects.toMatchObject({
    code: "no-tools",
  });
  expect(await found()).toHaveLength(3);
  await m.saveConnection({ server: id, tools: ["list_issues", "create_issue"], fixed: SHOP });
  // the server renames the argument: sent as before, it would hold nothing
  const [list, create] = TOOLS;
  server.tools = [{ ...list, inputSchema: of(["owner", "repository"]) }, create];
  const { server: now } = await m.refreshServer({ id });
  expect(now.connections?.[0]?.tools.map((t) => t.name)).toEqual(["create_issue"]);
  expect(await found()).toHaveLength(1);
}, 60_000);

test("a hidden field is in no answer, nor in a failure's words; a text is not shown", async () => {
  const { m, agent, id } = await tracker();
  const { server: now } = await m.saveConnection({
    server: id,
    tools: ["list_issues"],
    fixed: SHOP,
    hidden: ["author.email"],
  });
  const issues = now?.connections?.[0]?.tools[0]?.command ?? "";
  expect(JSON.parse((await agent(issues, {})).value.text)).toEqual([
    { title: "Crash", author: { login: "eve" }, repo: "shop" },
  ]);
  const words = await agent(issues, { state: "words" });
  expect(words.status).not.toBe(200);
  expect(JSON.stringify(words)).toContain('"hidden"');
  const broken = await agent(issues, { state: "broken" });
  expect(broken.value.failed).toBe(true);
  expect(JSON.stringify([words, broken])).not.toContain("eve@");
}, 60_000);

test("fields are hidden at any depth, in data written as a text too", () => {
  expect(hide('{"a":[{"Email":1,"b":{"email":2,"c":3}}]}', ["email"])).toBe(
    '{"a":[{"b":{"c":3}}]}',
  );
  expect(hide('{"author":{"email":1},"email":2}', ["author.email"])).toBe(
    '{"author":{},"email":2}',
  );
  expect(hide('{"body":"{\\"email\\":1,\\"x\\":2}"}', ["email"])).toBe('{"body":"{\\"x\\":2}"}');
  // a name may have the dot itself
  expect(hide('{"author.email":1,"author.login":2,"xauthor.email":3}', ["author.email"])).toBe(
    '{"author.login":2,"xauthor.email":3}',
  );
  expect(hide('{"author.email":1,"femail":2}', ["email"])).toBe('{"femail":2}');
  for (const text of ["eve", '"eve"', "3", "[not data"])
    expect(hide(text, ["email"])).toBeUndefined();
});

test("changing one thing of a connection leaves the rest as it was", async () => {
  const { m, id } = await tracker();
  const made = await m.saveConnection({
    server: id,
    tools: ["list_issues"],
    fixed: SHOP,
    hidden: ["email"],
    reads: "ask",
    writes: "block",
  });
  const { id: connection = "" } = made.server?.connections?.[0] ?? {};
  const of = { server: id, id: connection, tools: ["list_issues", "create_issue"] };
  const changed = (await m.saveConnection({ ...of, reads: "policy" })).server?.connections?.[0];
  expect(changed).toMatchObject({ fixed: SHOP, hidden: ["email"], writes: "block" });
  expect(changed?.reads).toBeUndefined();
  expect(changed?.tools).toHaveLength(2);
  const cleared = await m.saveConnection({ ...of, fixed: {}, hidden: [] });
  expect(cleared.server?.connections?.[0]).toMatchObject({ fixed: {}, hidden: [] });
}, 60_000);

test("a removed connection gives nothing else back, and comes back by Undo", async () => {
  const { app, m, found, id } = await tracker();
  const { server: now } = await m.saveConnection({
    server: id,
    tools: ["list_issues"],
    fixed: SHOP,
  });
  const connection = now?.connections?.[0]?.id ?? "";
  const before = await found();
  await expect(
    app.runAs("bob", api.RemoveConnection, { server: id, id: connection }),
  ).rejects.toMatchObject({ code: "owner-only" });
  await expect(
    app.runAs("bob", api.SaveConnection, { server: id, tools: ["search_code"] }),
  ).rejects.toMatchObject({ code: "owner-only" });
  const gone = await m.removeConnection({ server: id, id: connection, confirm: false });
  expect(gone.server.connections).toEqual([]);
  expect(await found()).toEqual([]);
  // nor after a sleep
  app.sleep();
  expect(await found()).toEqual([]);
  await m.restoreConnection({ server: id, id: connection });
  expect(await found()).toEqual(before);
  await expect(m.restoreConnection({ server: id, id: connection })).rejects.toMatchObject({
    code: "no-connection",
  });
}, 60_000);

test("a restricted connection says so, until its owner says otherwise", async () => {
  const { app, m, id } = await tracker();
  const part = { server: id, tools: ["list_issues"] };
  const made = (await m.saveConnection({ ...part, restricted: true })).server?.connections?.[0];
  expect(made).toMatchObject({ restricted: true });
  // a change that does not speak of it keeps it, and a sleep
  const again = { ...part, id: made?.id, name: "Shop" };
  expect((await m.saveConnection(again)).server?.connections).toMatchObject([
    { name: "Shop", restricted: true },
  ]);
  app.sleep();
  expect((await m.listServers({})).servers[0]?.connections).toMatchObject([{ restricted: true }]);
  const off = (await m.saveConnection({ ...again, restricted: false })).server?.connections?.[0];
  expect(off).not.toHaveProperty("restricted");
}, 60_000);

test("a member's own: no say on the policy, which is the owner's", async () => {
  const { server, app } = await tracker();
  const own = await app.runAs("bob", api.AddServer, { name: "Mine", address: server.address });
  const given = { server: own.server.id, tools: ["create_issue"] };
  await expect(
    app.runAs("bob", api.SaveConnection, { ...given, writes: "allow" }),
  ).rejects.toMatchObject({ code: "owner-choice" });
  const saved = await app.runAs("bob", api.SaveConnection, given);
  expect(saved.server.connections).toHaveLength(1);
}, 60_000);

test("the form: what it is held to, then the tools that can be", async () => {
  const { app, m, id } = await tracker();
  const tab = new Subscriber("alice", await app.connect());
  await app.run(ShowWorkbench);
  const { surfaceId } = await m.showServers({});
  await tab.until(() => tab.model(surfaceId)?.servers?.length === 1);
  await tab.act(surfaceId, "connect", { server: id });
  const bench = dialogsView("alice");
  const dialog = () => tab.model(bench)?.dialog;
  const next = async (values: object) => {
    const was = dialog().id;
    await tab.act(bench, "answer", { id: was, choice: "ok", values });
    await tab.until(() => dialog() && dialog().id !== was);
  };
  await tab.until(() => dialog());
  const first = { name: "Shop", fixed: "owner: acme\nrepo", hidden: "email" };
  await next(first);
  expect(dialog().problem).toBe("Write it as name: value. This is not: repo");
  await next({ ...first, fixed: "owner: acme\nrepo = shop\npage: 2", writes: "review" });
  // only what takes all three; what reads is chosen already
  expect(dialog().inputs).toMatchObject([{ label: "List issues", value: true }]);
  await tab.act(bench, "answer", { id: dialog().id, choice: "ok", values: { "tool-0": true } });
  await tab.until(() => tab.model(surfaceId).servers[0].connections.length === 1);
  const [shown] = tab.model(surfaceId).servers[0].connections;
  expect(shown).toMatchObject({
    name: "Shop",
    about: "Only for: owner acme, repo shop, page 2 · Tools: List issues · Hidden: email",
  });
  const [kept] = (await m.listServers({})).servers[0]?.connections ?? [];
  expect(kept).toMatchObject({ fixed: { ...SHOP, page: 2 }, hidden: ["email"], writes: "review" });
}, 60_000);
