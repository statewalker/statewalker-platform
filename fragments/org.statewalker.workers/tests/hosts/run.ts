// A project's Worker on each host of the platform (statewalker/statewalker-platform#381):
//
//   node tests/hosts/run.ts workerd|cellb|bun|cloudflare
//
// The Worker answers and its Durable Object keeps its data over a new build and a restart; an alarm
// comes after a restart; an error is told with its place; a Worker that never yields does not stop
// the host. On CellB in Node and Bun Workers are off until the environment turns them on.
// (A tab's edge is behind its page: Code studio's scenario runs one there.)

import assert from "node:assert/strict";
import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import {
  ID,
  type LogLine,
  ReadLog,
  ReadWorker,
  type WorkerState,
} from "@statewalker/fragment.workers/api";
import { WriteFile } from "@statewalker/system.files/api";
import { app } from "./build.ts";
import { RT, workersApp } from "./catalog.ts";

const host = process.argv[2] as Host;
if (!HOSTS.includes(host) || host === "node" || host === "browser")
  throw new Error(`Not a host of this test: "${host}"`);
/** A server's process, whose files and environment a Worker could read. */
const server = host === "cellb" || host === "bun";
const SWITCH = "STATEWALKER_SCRIPTS";
delete process.env[SWITCH];

const SITE = "resource://w/shop";
const WORKER = `import { DurableObject } from "cloudflare:workers";
import { label } from "./label";

export class Counter extends DurableObject {
  async add(by: number) {
    const n = ((await this.ctx.storage.get<number>("n")) ?? 0) + by;
    await this.ctx.storage.put("n", n);
    return n;
  }
  async fetch(request: Request) {
    return new Response(this.ctx.id.name + ":" + (await request.text()), { status: 201 });
  }
  async later(ms: number) {
    await this.ctx.storage.setAlarm(Date.now() + ms);
  }
  async alarm() {
    console.log("alarm", await this.add(100));
  }
}
export default {
  async fetch(request: Request, env: any) {
    const { pathname } = new URL(request.url);
    const counter = env.COUNTER.getByName("a");
    if (pathname === "/add") return new Response(label + (await counter.add(1)));
    if (pathname === "/later") return new Response(String(await counter.later(1500)));
    if (pathname === "/object") return counter.fetch(request);
    if (pathname === "/loop") for (;;);
    if (pathname === "/fail")
      throw new RangeError("too many");
    return Response.json({ city: env.CITY }, { headers: { "x-mine": "1" } });
  },
};
`;
const line = WORKER.slice(0, WORKER.indexOf("throw new Range")).split("\n").length;
const SOURCES: Record<string, string> = {
  ".project/manifest.json": JSON.stringify({ name: "shop" }),
  "wrangler.json": JSON.stringify({
    main: "src/worker.ts",
    compatibility_date: "2026-01-01",
    vars: { CITY: "Lille" },
    durable_objects: { bindings: [{ name: "COUNTER", class_name: "Counter" }] },
    assets: { directory: "public" },
  }),
  "src/worker.ts": WORKER,
  "src/label.ts": 'export const label = "one ";\n',
  "public/index.html": "<h1>Shop</h1>",
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

await runOnHost(app, host, async (run) => {
  const say = (text: string) => console.log(`   ${text}`);
  console.log(`\nA project's Worker on ${host}`);
  await run.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: workersApp.id,
    mounts: ["w"],
  });
  const command = <T>(c: { id: string }, args: object = {}) =>
    run.api("runtime", RT, "run", c.id, args) as Promise<T>;
  const write = (path: string, text: string) =>
    command(WriteFile, { uri: `${SITE}/${path}`, text });
  for (const [path, text] of Object.entries(SOURCES)) await write(path, text);
  const make = async () => {
    await command(Build, { project: "shop" });
    assert.deepEqual(await command(ListProblems, { project: "shop" }), { problems: [] });
  };
  await make();
  const state = () => command<WorkerState>(ReadWorker);
  if (server) {
    assert.equal((await state()).why, "host-off");
    process.env[SWITCH] = "on";
    await run.restart();
    say("off until the operator turned it on");
  }
  const now = await state();
  assert.equal(now.host, "on");
  assert.ok(now.version, JSON.stringify(now));

  const ask = async (path: string, init?: RequestInit) => {
    assert.ok(run.edge);
    // asked anew: a restart may be another address
    const { fetch, login } = run.edge;
    const token = await login("alice");
    const started = Date.now();
    const answer = await askPage(
      async (to, { method, headers, body }) =>
        fetch(
          new Request(`http://local/runtimes/${RT}/fragments/${ID}/${to}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project: SITE, file: `${SITE}/src/worker.ts` },
      new Request(`http://ps-x.localhost${path}`, init),
    );
    return {
      status: answer.status,
      mine: answer.headers.get("x-mine"),
      text: await answer.text(),
      ms: Date.now() - started,
    };
  };
  const first = await ask("/env");
  assert.deepEqual([first.status, first.mine, first.text], [200, "1", '{"city":"Lille"}']);
  assert.equal((await ask("/")).text, "<h1>Shop</h1>");
  say(`the first answer: ${first.ms} ms; the next: ${(await ask("/env")).ms} ms`);
  assert.equal((await ask("/add")).text, "one 1");
  assert.equal((await ask("/add")).text, "one 2");
  const posted = await ask("/object", { method: "POST", body: "é" });
  assert.deepEqual([posted.status, posted.text], [201, "a:é"]);

  await write("src/label.ts", 'export const label = "two ";\n');
  await make();
  assert.equal((await ask("/add")).text, "two 3");
  await run.restart();
  assert.equal((await ask("/add")).text, "two 4");
  say("the object kept its data over a new build and a restart");

  await ask("/later");
  const log = async () => (await command<{ lines: LogLine[] }>(ReadLog)).lines;
  assert.ok((await state()).objects[0]?.alarm);
  await run.restart();
  let rang: LogLine | undefined;
  for (let i = 0; i < 80 && !rang; i++) {
    await wait(100);
    rang = (await log()).find((l) => l.text === "alarm 104");
  }
  assert.ok(rang, JSON.stringify(await log()));
  assert.equal(rang.object, "Counter a");
  say("an alarm came after a restart");

  const failed = await ask("/fail");
  assert.equal(failed.status, 500);
  // on a server's process too, where CellB bundles loaded code anew
  assert.equal(failed.text, `RangeError: too many\nsrc/worker.ts:${line}`);
  const error = (await log()).find(({ level }) => level === "error");
  assert.deepEqual([error?.path, error?.line], ["src/worker.ts", line]);
  if (!server) {
    const looped = await ask("/loop");
    assert.equal(looped.status, 500);
    say(`one that never ends: ${looped.text.split("\n")[0]} (${looped.ms} ms)`);
  }
  assert.equal((await ask("/add")).text, "two 105");
});
console.log("\nOK");
process.exit(0);
