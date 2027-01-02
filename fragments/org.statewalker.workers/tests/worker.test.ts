// A project's Worker and its Durable Objects, inside workerd (statewalker/statewalker-platform#381).

import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { Build } from "@statewalker/fragment.build/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { Delete, ReadFile, Rename } from "@statewalker/system.files/api";
import { dialogsView, WORKBENCH_VIEW } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { SetVariable } from "../src/api.js";
import { webApp } from "../src/web-app.js";
import { MAIN, SITE, settings, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

const COUNTER = `import { DurableObject } from "cloudflare:workers";
import { greeting } from "./text";
interface Env { COUNTER: DurableObjectNamespace<Counter>; CITY: string; KEY: string }
export class Counter extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec("create table if not exists counts (n integer)");
    });
  }
  add(by: number) {
    this.ctx.storage.sql.exec("insert into counts values (?)", by);
    return this.total();
  }
  total() {
    console.log("counted", { name: this.ctx.id.name });
    return this.ctx.storage.sql.exec("select coalesce(sum(n), 0) as n from counts").one().n;
  }
  fail() {
    throw new RangeError("no more");
  }
  async fetch(request: Request) {
    return Response.json({ url: request.url, text: await request.text(), id: String(this.ctx.id) });
  }
}
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    const counter = env.COUNTER.get(env.COUNTER.idFromName(url.searchParams.get("name") ?? "a"));
    if (url.pathname === "/add") return Response.json(await counter.add(2));
    if (url.pathname === "/total") return new Response(greeting + (await counter.total()));
    if (url.pathname === "/fail") return new Response(await counter.fail());
    if (url.pathname === "/throw")
      throw new TypeError("not here");
    if (url.pathname === "/object") return counter.fetch(request);
    if (url.pathname === "/env") return Response.json([env.CITY, env.KEY]);
    return new Response("nothing", { status: 404, headers: { "x-mine": "1" } });
  },
};
`;
const TEXT = `export const greeting = "Total: ";\n`;
const SOURCES = {
  "wrangler.jsonc": `// the shop\n${settings(["Counter"], { vars: { CITY: "Lille" } })}`,
  ".dev.vars": "KEY='k 1'\n",
  "src/worker.ts": COUNTER,
  "src/text.ts": TEXT,
};

inWorkerd("the Worker answers; its Durable Objects keep their data over a build", async () => {
  const { make, ask, write, on } = await start(SOURCES);
  expect(await make()).toEqual([]);
  expect(await (await ask("/add")).json()).toBe(2);
  expect(await (await ask("/add")).json()).toBe(4);
  expect(await (await ask("/add?name=b")).json()).toBe(2);
  const answer = await ask("/none");
  expect([answer.status, answer.headers.get("x-mine")]).toEqual([404, "1"]);
  expect(await (await ask("/env")).json()).toEqual(["Lille", "k 1"]);
  const asked = await ask("/object?name=é", { method: "POST", body: "né" });
  expect(await asked.json()).toMatchObject({
    url: "http://ps-x.localhost/object?name=%C3%A9",
    text: "né",
    id: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
  await write("src/text.ts", TEXT.replace("Total", "Sum"));
  expect(await make()).toEqual([]);
  expect(await (await ask("/total")).text()).toBe("Sum: 4");
  expect(await on.readWorker({})).toMatchObject({
    main: "src/worker.ts",
    host: "on",
    missing: [],
    objects: [{ name: "a" }, { name: "b" }, { name: "é" }],
  });
});

inWorkerd("the log tells what was asked, written and thrown, with its place", async () => {
  const { make, ask, on, problems } = await start(SOURCES);
  await make();
  await ask("/add");
  const thrown = await ask("/throw");
  expect([thrown.status, await thrown.text()]).toEqual([
    500,
    "TypeError: not here\nsrc/worker.ts:34",
  ]);
  expect(await (await ask("/fail")).text()).toContain("RangeError: no more");
  const { lines } = await on.readLog({});
  expect(lines).toMatchObject([
    { level: "info", text: 'counted {"name":"a"}', object: "Counter a", path: "src/worker.ts" },
    { level: "request", text: expect.stringMatching(/^GET \/add 200 \d+ ms$/) },
    { level: "error", text: "TypeError: not here", path: "src/worker.ts", line: 34 },
    { level: "request" },
    { level: "error", text: "RangeError: no more", path: "src/worker.ts" },
    { level: "request" },
  ]);
  expect(await problems()).toMatchObject([
    { severity: "error", path: "src/worker.ts", message: "RangeError: no more" },
    { severity: "error", path: "src/worker.ts", line: 34 },
  ]);
  await on.clearLog({ confirm: false });
  expect((await on.readLog({})).lines).toEqual([]);
  expect(await problems()).toEqual([]);
  // Undo
  await on.restoreLog({});
  expect((await on.readLog({})).lines).toEqual(lines);
  // one cleared before is gone for good
  await on.clearLog({ confirm: false });
  await on.clearLog({ confirm: false });
  await on.restoreLog({});
  expect((await on.readLog({})).lines).toEqual([]);
});

/** Makes the project of `worker`, with these classes and more settings. */
const made = async (worker: string, classes: string[] = [], more: object = {}, files = {}) => {
  const its = await start({
    "wrangler.json": settings(classes, more),
    "src/worker.ts": worker,
    ...files,
  });
  return { ...its, found: await its.make() };
};

inWorkerd("static files answer first, and are the Worker's too", async () => {
  const { ask } = await made(
    `export default { async fetch(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname === "/again") return env.FILES.fetch(new URL("/about", request.url));
  return new Response("worker " + pathname);
} };`,
    [],
    { assets: { directory: "./public", binding: "FILES" } },
    { "public/index.html": "<h1>home</h1>", "public/about.html": "about", "public/a.css": "a{}" },
  );
  const read = async (path: string) => {
    const answer = await ask(path);
    return [answer.status, answer.headers.get("content-type")?.split(";")[0], await answer.text()];
  };
  expect(await read("/")).toEqual([200, "text/html", "<h1>home</h1>"]);
  expect(await read("/a.css")).toEqual([200, "text/css", "a{}"]);
  expect(await read("/again")).toEqual([200, "text/html", "about"]);
  expect(await read("/api/x")).toEqual([200, "text/plain", "worker /api/x"]);
  expect(await read("/..%2fwrangler.json")).toEqual([
    200,
    "text/plain",
    "worker /..%2fwrangler.json",
  ]);
});

inWorkerd("an alarm comes with no page open; one that fails comes again", async () => {
  const { ask, on } = await made(
    `import { DurableObject } from "cloudflare:workers";
export class Clock extends DurableObject {
  async set() {
    await this.ctx.storage.setAlarm(Date.now() + 100);
    return await this.ctx.storage.getAlarm() > 0;
  }
  async alarm(info) {
    const rings = (await this.ctx.storage.get("rings") ?? 0) + 1;
    await this.ctx.storage.put("rings", rings);
    console.log("ring", rings, info.retryCount, await this.ctx.storage.getAlarm());
    if (rings === 1) throw new Error("not yet");
  }
  rings() { return this.ctx.storage.get("rings"); }
}
export default { async fetch(request, env) {
  const clock = env.CLOCK.getByName("wall");
  return Response.json(new URL(request.url).pathname === "/set" ? await clock.set() : (await clock.rings()) ?? 0);
} };`,
    ["Clock"],
  );
  expect(await (await ask("/set")).json()).toBe(true);
  expect((await on.readWorker({})).objects).toMatchObject([
    { class: "Clock", name: "wall", alarm: expect.any(Number) },
  ]);
  await expect.poll(async () => (await ask("/")).json(), { timeout: 20_000 }).toBe(2);
  const { lines } = await on.readLog({});
  expect(lines.filter((l) => l.object).map((l) => l.text)).toEqual([
    "ring 1 0 null",
    "not yet",
    "ring 2 1 null",
  ]);
  expect((await on.readWorker({})).objects).toEqual([
    { class: "Clock", name: "wall", id: expect.any(String) },
  ]);
  // erased for good
  expect(await on.eraseData({ confirm: false })).toEqual({ erased: 1 });
  expect(await (await ask("/")).json()).toBe(0);
});

const LATER = `import { DurableObject } from "cloudflare:workers";
export class Clock extends DurableObject {
  async set() { await this.ctx.storage.setAlarm(Date.now() + 1500); }
  async alarm() { console.log("rang", (await this.env.FILES.fetch("http://x/a.css")).status); }
  given() {
    const { waitUntil } = this.ctx;
    const same = this.last === undefined || this.last === waitUntil;
    this.last = waitUntil;
    this.ctx.waitUntil(Promise.resolve());
    return same;
  }
}
export default { async fetch(request, env) {
  const clock = env.CLOCK.getByName("wall");
  const { pathname } = new URL(request.url);
  if (pathname === "/set") await clock.set();
  if (pathname === "/given") return Response.json([await clock.given(), await clock.given(), await clock.given()]);
  return new Response("done");
} };`;
const clock = () =>
  made(
    LATER,
    ["Clock"],
    { assets: { directory: "./public", binding: "FILES" } },
    { "public/a.css": "a{}" },
  );

inWorkerd("a project that is gone rings no alarm, until it is there again", async () => {
  const { app, ask, on, write } = await clock();
  await (await ask("/set")).text();
  const rang = async () => (await on.readLog({})).lines.filter((l) => l.text === "rang 200").length;
  await app.run(Delete, { uris: [`${SITE}/wrangler.json`], confirm: false } as never);
  await new Promise((r) => setTimeout(r, 2500));
  await write(
    "wrangler.json",
    settings(["Clock"], { assets: { directory: "./public", binding: "FILES" } }),
  );
  expect(await rang()).toBe(0);
  expect((await on.readWorker({})).objects).toMatchObject([{ alarm: expect.any(Number) }]);
  await ask("/");
  await expect.poll(rang, { timeout: 10_000 }).toBe(1);
});

inWorkerd("an alarm that comes after a rename has the project's files", async () => {
  const { app, ask, on } = await clock();
  await (await ask("/set")).text();
  await app.run(Rename, { uri: SITE, name: "store" });
  await expect
    .poll(async () => (await on.readLog({})).lines.map((l) => l.text), { timeout: 10_000 })
    .toContain("rang 200");
});

inWorkerd("an object that goes on has one waitUntil, however many events come", async () => {
  const { ask } = await clock();
  expect(await (await ask("/given")).json()).toEqual([true, true, true]);
});

inWorkerd("objects call each other, and work goes on after the answer", async () => {
  const { ask, on } = await made(
    `import { DurableObject, env as all } from "cloudflare:workers";
export class Node extends DurableObject {
  async sum(n) { return n === 0 ? 0 : n + await this.env.NODE.getByName("n" + (n - 1)).sum(n - 1); }
  give() { return { at: new Date(0), bytes: new Uint8Array([1, 2]), map: new Map([["a", 1]]) }; }
}
export default { async fetch(request, env, ctx) {
  const { pathname } = new URL(request.url);
  if (pathname === "/later") {
    ctx.waitUntil(new Promise((r) => setTimeout(r, 200)).then(() => console.warn("later")));
    return new Response("now");
  }
  if (pathname === "/give") {
    const { at, bytes, map } = await env.NODE.getByName("n").give();
    return Response.json([at.getTime(), [...bytes], map.get("a")]);
  }
  if (pathname === "/id") return new Response(String(env.NODE.get(env.NODE.newUniqueId()).id));
  return Response.json([await env.NODE.getByName("top").sum(3), all.CITY ?? null]);
} };`,
    ["Node"],
    { vars: { CITY: "Lyon" } },
  );
  expect(await (await ask("/")).json()).toEqual([6, "Lyon"]);
  expect(await (await ask("/give")).json()).toEqual([0, [1, 2], 1]);
  expect(await (await ask("/id")).text()).toMatch(/^[0-9a-f]{64}$/);
  expect(await (await ask("/later")).text()).toBe("now");
  await expect
    .poll(async () => (await on.readLog({})).lines.at(-1), { timeout: 5000 })
    .toMatchObject({ level: "warn", text: "later", path: "src/worker.ts" });
});

inWorkerd("one that does not start, or never ends, says so", async () => {
  const { ask, write, make, found, problems } = await made(
    `const settings = undefined;

export const city = settings.city;
export default { fetch: () => new Response(city) };`,
  );
  expect(found).toEqual([]);
  expect(await (await ask("/")).text()).toMatch(/^TypeError: .*\nsrc\/worker\.ts:3$/);
  expect(await problems()).toMatchObject([{ path: "src/worker.ts", line: 3 }]);
  await write("src/worker.ts", "export default { fetch() { for (;;); } };");
  await make();
  // the errors were another version's
  expect(await problems()).toEqual([]);
  expect(await (await ask("/")).text()).toMatch(/ran for too long/);
  await write("src/worker.ts", "export const fetch = 1;");
  await make();
  expect(await (await ask("/")).text()).toMatch(/no default export/);
  await write("wrangler.json", settings(["Gone"]));
  expect(await (await ask("/")).text()).toMatch(
    /class Gone, which the main module does not export/,
  );
});

inWorkerd(
  "what the settings ask for and is not here is a problem; so is a damaged file",
  async () => {
    const { found, write, problems, on } = await made(
      "export default { fetch: () => new Response('') };",
      [],
      { kv_namespaces: [{ binding: "KV" }], triggers: { crons: [] } },
    );
    expect(found).toMatchObject([
      { path: "wrangler.json", severity: "warning", message: '"kv_namespaces" has no effect here' },
      { path: "wrangler.json", severity: "warning", message: '"triggers" has no effect here' },
    ]);
    await write("wrangler.json", "{ main: 1 }");
    expect(await problems()).toMatchObject([{ path: "wrangler.json", severity: "error" }]);
    expect(await on.readWorker({})).toMatchObject({ why: "bad-config" });
  },
);

inWorkerd("only who may read the project is answered, and an agent never", async () => {
  const { app, as, on, ask } = await start(SOURCES);
  // not built yet
  expect((await ask("/env")).status).toBe(404);
  expect(await on.readWorker({})).toMatchObject({ why: "not-built" });
  await app.run(Build, { project: "shop" });
  await app.call("share", "bob", "viewer");
  const bob = await app.host.login("bob");
  expect((await as(bob)("/env")).status).toBe(200);
  expect((await as(bob)("/env", { method: "POST" })).status).toBe(403);
  expect((await as(asAgent(bob, "assistant"))("/env")).status).toBe(404);
  expect((await as(await app.host.login("dave"))("/env")).status).toBeGreaterThanOrEqual(403);
  await app.call("setRules", [{ path: `${SITE}/${MAIN}`, mode: "hidden", user: "bob" }]);
  expect((await as(bob)("/env")).status).toBe(404);
});

inWorkerd("a project that is renamed keeps its objects", async () => {
  const { app, make, ask, write, on } = await start(SOURCES);
  await make();
  await ask("/add");
  const objects = async (project: string) =>
    (await on.readWorker({ project })).objects.map((object) => object.name);
  await app.run(Rename, { uri: SITE, name: "store" });
  expect(await objects("resource://w/store")).toEqual(["a"]);
  // one made where it was has nothing of it, and it keeps its own when it goes on
  const files = { ".project/manifest.json": JSON.stringify({ name: "second" }), ...SOURCES };
  for (const [path, text] of Object.entries(files)) await write(path, text);
  await app.run(Build, { project: "second" });
  expect(await objects(SITE)).toEqual([]);
  await ask("/add?name=b");
  await app.run(Rename, { uri: "resource://w/store", name: "depot" });
  expect(await objects("resource://w/depot")).toEqual(["a"]);
  expect(await objects(SITE)).toEqual(["b"]);
});

inWorkerd("the view shows the Worker its member works on", async () => {
  const { app, make, ask, on } = await start(SOURCES);
  await make();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await on.showWorker({});
  await tab.until(() => tab.model(surfaceId)?.heading === "shop: src/worker.ts");
  await ask("/add");
  await tab.until(() => (tab.model(surfaceId)?.log as unknown[] | undefined)?.length === 2);
  expect(tab.model(surfaceId)).toMatchObject({
    none: "",
    detail: "",
    objects: [{ text: "Counter a" }],
    log: [{ text: expect.stringContaining("GET /add 200"), places: [] }, { places: [{}] }],
  });
});

inWorkerd("the view goes back to the project its member turns to, and has a way back", async () => {
  const { app, write, on } = await start(SOURCES);
  const other = "resource://w/other";
  const at = { ".project/manifest.json": JSON.stringify({ name: "other" }), ...SOURCES };
  for (const [path, text] of Object.entries(at)) await write(path, text, other);
  const workOn = (project: string) => app.run(ShowPreview, { project });
  await workOn(SITE);
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await on.showWorker({ project: other });
  const view = () => tab.model(surfaceId) as { project: string; buttons: { label: string }[] };
  await tab.until(() => view()?.project === other && view().buttons[0]?.label === "Show shop");
  await tab.act(surfaceId, "go", { go: "back" });
  const label = () => view().buttons[0]?.label;
  await tab.until(() => view().project === SITE && label() === "Open the preview");
  // named from the other, it follows once its member turns to the first again
  await workOn(other);
  await on.showWorker({ project: other });
  await tab.until(() => view().project === other);
  await workOn(SITE);
  await tab.until(() => view().project === SITE);
});

inWorkerd("who erases the data is told of what, and the preview loads again", async () => {
  const { app, make, ask, on } = await start(SOURCES);
  await make();
  await ask("/add");
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowPreview, { project: SITE });
  const version = () => (tab.model(surfaceId)?.page as { version: string } | undefined)?.version;
  await tab.until(version);
  const before = version();
  const erased = on.eraseData({});
  const asked = () =>
    [dialogsView("alice"), WORKBENCH_VIEW]
      .map((id) => ({ id, dialog: tab.model(id)?.dialog as { id: string; message: string } }))
      .find(({ dialog }) => dialog);
  await tab.until(asked);
  const { id, dialog } = asked() as NonNullable<ReturnType<typeof asked>>;
  expect(dialog.message).toMatch(/alarms: Counter a\. The variables and secrets stay/);
  await tab.act(id, "answer", { id: dialog.id, choice: "erase" });
  expect(await erased).toEqual({ erased: 1 });
  await app.run(ShowPreview, { project: SITE });
  await tab.until(() => version() !== before);
});

inWorkerd("a new web app: its pages, its Worker and what it keeps", async () => {
  const { app, make, ask, on } = await start(webApp("shop"));
  expect(await make()).toEqual([]);
  const read = async (path: string) =>
    (await app.run(ReadFile, { uri: `${SITE}/build/${path}` })).text;
  expect(await read("index.html")).toContain("<h1>Guest book</h1>");
  expect(await read("main.js")).toContain('fetch("/api/messages")');
  await expect(read("server/worker.js")).rejects.toBeTruthy();
  const sign = (text: string) =>
    ask(
      "/api/messages",
      { method: "POST", body: new URLSearchParams({ text }) },
      "server/worker.ts",
    );
  expect((await sign(" ")).status).toBe(400);
  await sign("Hello\n there");
  expect(await (await sign("Second")).json()).toMatchObject([
    { text: "Second" },
    { text: "Hello there" },
  ]);
  expect((await on.readWorker({})).objects).toMatchObject([{ class: "GuestBook", name: "main" }]);
});

inWorkerd("variables of its own; a secret comes from the owner's vault", async () => {
  const { app, make, ask, on } = await start(SOURCES);
  expect(await make()).toEqual([]);
  const env = async () => (await ask("/env")).json();
  expect(await env()).toEqual(["Lille", "k 1"]);
  expect(await (await ask("/add")).json()).toBe(2);
  await on.setVariable({ name: "CITY", value: "Metz", secret: false });
  expect(await env()).toEqual(["Metz", "k 1"]);
  // no page has the vault's password
  await expect(on.setVariable({ name: "KEY", value: "k 2" })).rejects.toMatchObject({
    code: "still-locked",
  });
  const page = await app.host.connect(app.runtime, "storage");
  const agent = vaultAgent(async () => "correct horse");
  servePageFiles(page as never, async () => ({}) as never, { answer: (r) => agent.answer(r) });
  expect(await on.setVariable({ name: "KEY", value: "k 2" })).toEqual({ set: true });
  expect(await env()).toEqual(["Metz", "k 2"]);
  const { variables } = await on.readWorker({});
  expect(variables).toEqual([
    { name: "CITY", secret: false, value: "Metz" },
    { name: "KEY", secret: true },
  ]);
  await expect(on.setVariable({ name: "a b", value: "x" })).rejects.toBeTruthy();
  const byAgent = await app.host.fetch(
    new Request("http://local/api/runtime/run", {
      method: "POST",
      headers: { authorization: `Bearer ${asAgent(await app.host.login("alice"), "assistant")}` },
      body: JSON.stringify({
        name: app.runtime,
        args: [SetVariable.id, { name: "CITY", value: "x" }],
      }),
    }),
  );
  expect(byAgent.status).toBe(403);
  // it can't be read back: a question first, which nobody is here to answer
  await expect(on.removeVariable({ name: "KEY" })).rejects.toMatchObject({ code: "internal" });
  expect(await on.removeVariable({ name: "KEY", confirm: false })).toEqual({ removed: true });
  expect(await env()).toEqual(["Metz", "k 1"]);
  // the data stays
  expect(await (await ask("/total")).text()).toBe("Total: 2");
});
