// The data sources of a project (statewalker/statewalker-root#1163): what is asked of each kind, and
// inside workerd, how scripts use them by name; nothing outside of the machine is asked.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test, vi } from "vitest";
import { type Connection, ID } from "../src/api.js";
import {
  addressOf,
  askSource,
  askTransaction,
  sourcesOf,
  under,
  withSource,
} from "../src/sources.js";
import { AskDatabase, SITE, start, undo, vaultPage } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");
const KEY = "k3y-of-the-owner";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A network whose answers are `say`'s, and what it was asked. */
function network(say: (request: Request, body: string) => Response) {
  const asked: { method: string; url: string; headers: Record<string, string>; body: string }[] =
    [];
  const fetching = async (url: string | URL | Request, init?: RequestInit) => {
    // as workerd: "error" is refused there
    expect(["follow", "manual"]).toContain(init?.redirect ?? "follow");
    const request = new Request(url, init);
    const body = await request.clone().text();
    const headers = Object.fromEntries(request.headers);
    asked.push({ method: request.method, url: request.url, headers, body });
    return say(request, body);
  };
  return { asked, fetching: fetching as typeof fetch };
}

test("an address is https, with no key in it; a path stays under it", () => {
  expect(addressOf("libsql://db-me.turso.io", true)).toBe("https://db-me.turso.io/");
  expect(addressOf("http://localhost:8080/v1", true)).toBe("http://localhost:8080/v1");
  expect(addressOf("http://example.org", false)).toBe("http://example.org/");
  for (const bad of [
    "http://example.org",
    "https://u:p@example.org",
    "https://a.org?key=1",
    "x",
    "file:///etc",
  ])
    expect(() => addressOf(bad, true), bad).toThrow();
  const base = "https://api.example.org/v1";
  expect(under(base, "/a/b?c=1").href).toBe(`${base}/a/b?c=1`);
  expect(under(base, "").href).toBe(`${base}/`);
  expect(under(base, "//evil.org/x").href).toBe(`${base}/evil.org/x`);
  for (const bad of [
    "../v2",
    "%2e%2e/v2",
    "https://evil.org/v1/",
    "\\\\evil.org/v1/",
    "a/../../v10",
  ])
    expect(() => under(base, bad), bad).toThrow(/no address of this source/);
});

test("a manifest names its sources", () => {
  const manifest = { name: "a", scripts: { deploy: "hand" } };
  const named = withSource(manifest, "weather", "service");
  expect(named.scripts).toEqual({ deploy: "hand", sources: { weather: { kind: "service" } } });
  expect(sourcesOf(named)).toEqual({ weather: "service" });
  expect(sourcesOf(withSource(named, "weather", undefined))).toEqual({});
  expect(sourcesOf({ name: "a", scripts: { sources: { Bad: { kind: "folder" }, x: 1 } } })).toEqual(
    {},
  );
});

test("a service: its key added, its redirects followed under its address alone", async () => {
  const to: Connection = {
    kind: "service",
    url: "https://api.example.org/v1",
    writes: false,
    key: true,
  };
  const { asked, fetching } = network(({ url }) => {
    if (url.endsWith("/moved"))
      return new Response(null, { status: 302, headers: { location: "/v1/new" } });
    if (url.endsWith("/away"))
      return new Response(null, { status: 302, headers: { location: "https://evil.org/" } });
    return new Response("yes", { headers: { "x-a": "1", "set-cookie": "s=1" } });
  });
  const get = (url: string, method = "GET", source = to) =>
    askSource(
      "weather",
      source,
      KEY,
      [
        "fetch",
        {
          url,
          method,
          headers: [
            ["x-own", "1"],
            ["cookie", "c"],
          ],
        },
      ],
      fetching,
    );
  expect(await get("/moved")).toMatchObject({ status: 200, body: new TextEncoder().encode("yes") });
  expect(asked.map((a) => a.url)).toEqual([
    "https://api.example.org/v1/moved",
    "https://api.example.org/v1/new",
  ]);
  expect(asked[1]?.headers).toMatchObject({ authorization: `Bearer ${KEY}`, "x-own": "1" });
  expect(asked[1]?.headers.cookie).toBeUndefined();
  const { headers } = (await get("a")) as { headers: [string, string][] };
  expect(headers.map(([name]) => name)).toContain("x-a");
  expect(headers.map(([name]) => name)).not.toContain("set-cookie");
  await expect(get("away")).rejects.toThrow(/no address of this source/);
  await expect(get("a", "POST")).rejects.toThrow(/only read/);
  expect(asked.some((a) => a.url.includes("evil"))).toBe(false);
  await get("a", "POST", { ...to, header: "x-api-key", writes: true });
  expect(asked.at(-1)?.headers["x-api-key"]).toBe(KEY);
  expect(asked.at(-1)?.headers.authorization).toBeUndefined();
  await expect(askSource("weather", to, KEY, ["sql", "select 1", []], fetching)).rejects.toThrow(
    /has no "sql", it is a web service/,
  );
});

test("a database: each protocol's request, and its rows", async () => {
  const answers: Record<string, unknown> = {
    "https://db.turso.io/v2/pipeline": {
      results: [
        {
          type: "ok",
          response: {
            type: "execute",
            result: {
              cols: [{ name: "id" }, { name: "t" }, { name: "b" }, { name: "n" }],
              rows: [
                [
                  { type: "integer", value: "7" },
                  { type: "text", value: "é" },
                  { type: "blob", base64: "AQI=" },
                  { type: "null" },
                ],
              ],
            },
          },
        },
      ],
    },
    "https://api.cloudflare.com/d1/database/x/query": {
      success: true,
      result: [{ results: [{ id: 7 }] }],
    },
    "https://api.eu.neon.tech/sql": { rows: [{ id: 7 }] },
  };
  const { asked, fetching } = network(({ url }) => Response.json(answers[url] ?? {}));
  const ask = (to: object, key: string) =>
    askSource(
      "shop",
      { kind: "database", key: true, ...to } as never,
      key,
      ["sql", ["select * from a where b = ", " and c = ", ""], [1, "x"]],
      fetching,
    );
  expect(await ask({ protocol: "libsql", url: "https://db.turso.io/" }, KEY)).toEqual([
    { id: 7, t: "é", b: new Uint8Array([1, 2]), n: null },
  ]);
  expect(JSON.parse(asked[0]?.body ?? "").requests[0].stmt).toEqual({
    sql: "select * from a where b = ? and c = ?",
    args: [
      { type: "integer", value: "1" },
      { type: "text", value: "x" },
    ],
  });
  expect(
    await ask({ protocol: "d1", url: "https://api.cloudflare.com/d1/database/x" }, KEY),
  ).toEqual([{ id: 7 }]);
  expect(asked[1]).toMatchObject({ headers: { authorization: `Bearer ${KEY}` } });
  const connection = "postgresql://me:pw@ep-cool-1.eu.neon.tech/db?sslmode=require";
  expect(await ask({ protocol: "postgres" }, connection)).toEqual([{ id: 7 }]);
  expect(asked[2]).toMatchObject({ headers: { "neon-connection-string": connection } });
  expect(JSON.parse(asked[2]?.body ?? "")).toEqual({
    query: "select * from a where b = $1 and c = $2",
    params: [1, "x"],
  });
});

test("why a database refused is told, without the key", async () => {
  const to: Connection = {
    kind: "database",
    protocol: "libsql",
    url: "https://db.turso.io/",
    key: true,
  };
  const why = (say: () => Response) =>
    askSource("shop", to, KEY, ["sql", "select", []], network(say).fetching);
  await expect(why(() => Response.json({ error: `bad ${KEY}` }, { status: 401 }))).rejects.toThrow(
    'The source "shop": The database answered 401: bad •••',
  );
  const error = { results: [{ type: "error", error: { message: "no such table: a" } }] };
  await expect(why(() => Response.json(error))).rejects.toThrow("no such table: a");
  const moved = { status: 302, headers: { location: "https://evil.org/" } };
  await expect(why(() => new Response(null, moved))).rejects.toThrow(/answered 302/);
  await expect(why(() => new Response("x".repeat(11_000_000)))).rejects.toThrow(/too long/);
});

test("a transaction: all statements or none, in each protocol", async () => {
  const cell = { cols: [{ name: "n" }], rows: [[{ type: "integer", value: "3" }]] };
  const batch = (step_results: unknown[], step_errors: unknown[] = []) => ({
    results: [{ type: "ok", response: { type: "batch", result: { step_results, step_errors } } }],
  });
  const ok = { cols: [], rows: [] };
  const answers: Record<string, unknown> = {
    "https://db.turso.io/v2/pipeline": batch([ok, ok, cell, ok, null]),
    "https://d1.example.org/x/query": {
      success: true,
      result: [{ results: [] }, { results: [{ n: 3 }] }],
    },
    "https://api.eu.neon.tech/sql": { results: [{ rows: [] }, { rows: [{ n: 3 }] }] },
  };
  const { asked, fetching } = network(({ url }) => Response.json(answers[url] ?? {}));
  const ask = (to: object, key: string) =>
    askTransaction(
      "shop",
      { kind: "database", key: true, ...to } as never,
      key,
      [
        { sql: ["delete from a where b = ", ""], values: ["x"] },
        { sql: ["select 3 as n"], values: [] },
      ],
      fetching,
    );
  const turso = { protocol: "libsql", url: "https://db.turso.io/" };
  expect(await ask(turso, KEY)).toEqual([[], [{ n: 3 }]]);
  const { steps } = JSON.parse(asked[0]?.body ?? "").requests[0].batch;
  expect(steps.map((s: { stmt: { sql: string } }) => s.stmt.sql)).toEqual([
    "begin immediate",
    "delete from a where b = ?",
    "select 3 as n",
    "commit",
    "rollback",
  ]);
  // each runs only after the one before it did
  expect(steps.slice(1, 4).map((s: { condition: unknown }) => s.condition)).toEqual(
    [0, 1, 2].map((step) => ({ type: "ok", step })),
  );
  expect(await ask({ protocol: "d1", url: "https://d1.example.org/x" }, KEY)).toEqual([
    [],
    [{ n: 3 }],
  ]);
  expect(JSON.parse(asked[1]?.body ?? "").batch[0]).toEqual({
    sql: "delete from a where b = ?",
    params: ["x"],
  });
  const connection = "postgresql://me:pw@ep-cool-1.eu.neon.tech/db";
  expect(await ask({ protocol: "postgres" }, connection)).toEqual([[], [{ n: 3 }]]);
  expect(JSON.parse(asked[2]?.body ?? "").queries[0]).toEqual({
    query: "delete from a where b = $1",
    params: ["x"],
  });
  answers["https://db.turso.io/v2/pipeline"] = batch(
    [ok, null, null, null, ok],
    [null, { message: `no table for ${KEY}` }],
  );
  await expect(ask(turso, KEY)).rejects.toThrow('The source "shop": no table for •••');
  answers["https://d1.example.org/x/query"] = { success: true, result: [{ results: [] }] };
  await expect(ask({ protocol: "d1", url: "https://d1.example.org/x" }, KEY)).rejects.toThrow();
});

/** Does what its input says of each source; the answers, or why not. */
const DO = `export default async (all, { sources }) => {
  const done = [];
  for (const [name, what, ...args] of all)
    try {
      const it = await sources[name][what](...args);
      done.push(it instanceof Response ? it.status + " " + await it.text() : it ?? null);
    } catch (e) {
      done.push("no: " + e.message);
    }
  return done;
};
// weather
`;

inWorkerd("scripts use the three kinds by name; the key is told nowhere", async () => {
  const { asked, fetching } = network(({ url }, body) =>
    url.includes("turso")
      ? Response.json({
          results: [
            {
              response: {
                result: { cols: [{ name: "n" }], rows: [[{ type: "integer", value: "3" }]] },
              },
            },
          ],
        })
      : new Response(`sun ${body}`),
  );
  const { app, on, make } = await start({ "do.ts": DO });
  vi.stubGlobal("fetch", fetching);
  await vaultPage(app);
  await app.run(WriteFile, { uri: "resource://w/media/a/b.txt", text: "a photo" });
  expect(await make()).toEqual([]);
  const did = async (...all: unknown[][]) => {
    const ran = await on.runScript({ file: "do.ts", input: all });
    expect(JSON.stringify(ran)).not.toContain(KEY);
    return JSON.parse(ran.answer ?? "null");
  };
  expect(await did(["weather", "fetch", "today"])).toEqual([
    expect.stringMatching(/not connected/),
  ]);
  const weather = {
    name: "weather",
    kind: "service" as const,
    address: "https://api.example.org/v1",
    key: KEY,
  };
  expect(await on.setSource(weather)).toEqual({
    name: "weather",
    kind: "service",
    connected: true,
    to: { kind: "service", url: "https://api.example.org/v1", writes: false, key: true },
  });
  await on.setSource({ name: "shop", kind: "database", address: "libsql://db.turso.io", key: KEY });
  await on.setSource({ name: "media", kind: "folder", address: "resource://w/media" });
  expect(
    await did(
      ["weather", "fetch", "today"],
      ["weather", "fetch", "x", { method: "POST", body: "1" }],
      ["shop", "sql", "select ?", 3],
      ["media", "read", "a/b.txt"],
      ["media", "list"],
      ["media", "write", "c.txt", "x"],
      ["media", "read", "../tools/do.ts"],
      ["media", "sql", "select 1"],
    ),
  ).toEqual([
    "200 sun ",
    expect.stringMatching(/only read/),
    [{ n: 3 }],
    "200 a photo",
    [{ name: "a", path: "a", folder: true }],
    expect.stringMatching(/only read/),
    expect.stringMatching(/no path/),
    expect.stringMatching(/has no "sql", it is a folder/),
  ]);
  expect(asked.map((a) => a.headers.authorization)).toEqual([`Bearer ${KEY}`, `Bearer ${KEY}`]);
  // what may be sent and written is said once, and kept with the key
  await on.setSource({ name: "weather", kind: "service", address: weather.address, writes: true });
  await on.setSource({
    name: "media",
    kind: "folder",
    address: "resource://w/media",
    writes: true,
  });
  const input = [
    ["weather", "fetch", "x", { method: "POST", body: "1" }],
    ["media", "write", "c.txt", "new"],
  ];
  const { answer, log } = await on.runScript({ file: "do.ts", input });
  expect(JSON.parse(answer ?? "")).toEqual(["200 sun 1", null]);
  expect(log.map((l) => [l.level, l.text])).toEqual([
    ["act", "Ran weather: POST x"],
    ["act", "Wrote media: c.txt"],
  ]);
  expect(await app.run(ReadFile, { uri: "resource://w/media/c.txt" })).toMatchObject({
    text: "new",
  });
  await expect(
    on.setSource({ name: "weather", kind: "service", address: "https://evil.org" }),
  ).rejects.toMatchObject({ code: "bad-source" });
  // the manifest has the names alone
  const { text } = (await app.run(ReadFile, { uri: `${SITE}/.project/manifest.json` })) as {
    text: string;
  };
  expect(JSON.parse(text).scripts.sources).toEqual({
    weather: { kind: "service" },
    shop: { kind: "database" },
    media: { kind: "folder" },
  });
  await expect(on.removeSource({ name: "weather" })).rejects.toMatchObject({ code: "internal" });
  await on.removeSource({ name: "weather", confirm: false });
  expect((await on.listSources({})).sources.map((s) => s.name)).toEqual(["media", "shop"]);
  expect(await did(["weather", "fetch"])).toEqual([expect.stringMatching(/not connected/)]);
  // one without a key comes back whole
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  const media = async () => (await on.listSources({})).sources.find((s) => s.name === "media");
  const was = await media();
  await on.removeSource({ name: "media", confirm: false });
  expect(await media()).toBeUndefined();
  await undo(tab, "alice", "Data source removed: media");
  await expect.poll(media).toEqual(was);
  // a copy names its sources, and has none connected
  await app.run(WriteFile, {
    uri: "resource://w/copy/.project/manifest.json",
    text: text.replace('"tools"', '"copy"'),
  });
  expect((await on.listSources({ project: "copy" })).sources).toEqual([
    { name: "media", kind: "folder", connected: false },
    { name: "shop", kind: "database", connected: false },
    { name: "weather", kind: "service", connected: false },
  ]);
});

inWorkerd("a source connected anew while a script runs: its old key stays with it", async () => {
  let ask = () => {};
  const first = new Promise<void>((done) => {
    ask = done;
  });
  const { asked, fetching } = network(() => new Response("ok"));
  const { app, on, make } = await start({
    "do.ts": `export default async (_, { sources: { weather } }) => {
  await weather.fetch("a");
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 100));
    await weather.fetch("b").catch(() => {});
  }
};
`,
  });
  vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
    ask();
    return fetching(...args);
  });
  await vaultPage(app);
  expect(await make()).toEqual([]);
  const weather = { name: "weather", kind: "service" as const };
  await on.setSource({ ...weather, address: "https://old.example.org", key: "OLD-KEY" });
  const ran = on.runScript({ file: "do.ts" });
  await first;
  await on.setSource({ ...weather, address: "https://new.example.org", key: "NEW-KEY" });
  await ran;
  const sent = new Set(asked.map((a) => `${new URL(a.url).host} ${a.headers.authorization}`));
  expect([...sent]).toEqual(["old.example.org Bearer OLD-KEY", "new.example.org Bearer NEW-KEY"]);
});

inWorkerd("another fragment asks a database of the project, its key told to nobody", async () => {
  const ok = { cols: [], rows: [] };
  const cell = { cols: [{ name: "n" }], rows: [[{ type: "integer", value: "3" }]] };
  let result: object = { step_results: [ok, cell, ok, null], step_errors: [] };
  const { asked, fetching } = network(() => Response.json({ results: [{ response: { result } }] }));
  const { app, on, make } = await start({ "do.ts": DO });
  vi.stubGlobal("fetch", fetching);
  await vaultPage(app);
  await make();
  const ask = (name: string) => app.run(AskDatabase, { name, statements: ["select 3 as n"] });
  expect((await ask("shop")).why).toContain("not connected");
  await on.setSource({ name: "shop", kind: "database", address: "libsql://db.turso.io", key: KEY });
  await on.setSource({ name: "media", kind: "folder", address: "resource://w/media" });
  expect(await ask("shop")).toEqual({ rows: '[[{"n":3}]]' });
  expect(asked.at(-1)?.headers.authorization).toBe(`Bearer ${KEY}`);
  expect((await ask("media")).why).toContain("it is a folder");
  result = { step_results: [ok], step_errors: [null, { message: `bad ${KEY}` }] };
  expect(await ask("shop")).toEqual({ why: 'The source "shop": bad •••' });
});

inWorkerd("only an administrator connects a source, and never an agent", async () => {
  const { app, on, make } = await start({ "do.ts": DO });
  await make();
  await app.call("share", "bob", "editor");
  await on.setSource({ name: "media", kind: "folder", address: "resource://w/media" });
  const [alice, bob] = await Promise.all(["alice", "bob"].map((user) => app.host.login(user)));
  const as = async (token: string, command: string, args: object) => {
    const answer = await app.host.fetch(
      new Request(
        `http://local/runtimes/${app.runtime}/run/${encodeURIComponent(`${ID}/${command}`)}`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify(args),
        },
      ),
    );
    return { status: answer.status, text: await answer.text() };
  };
  const args = { name: "x", kind: "folder", address: "resource://w/media" };
  for (const token of [bob ?? "", asAgent(alice ?? "", "assistant")])
    expect((await as(token, "set-source", args)).status).toBeGreaterThanOrEqual(400);
  expect((await on.listSources({})).sources.map((s) => s.name)).toEqual(["media"]);
  const seen = await as(bob ?? "", "list-sources", {});
  expect(seen.text).not.toContain("resource://w/media");
});
