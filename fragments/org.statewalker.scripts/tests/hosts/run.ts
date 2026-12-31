// Scripts on each host of the platform (statewalker/statewalker-root#1147):
//
//   node tests/hosts/run.ts workerd|cellb|bun|browser|cloudflare
//
// A project's script with a package of the npm registry is built and run; a script reaches no
// address inside the host's network and no variable of the host; one that never answers, one that
// never yields and one that takes memory without end fail, and the next runs; a run cut off by a
// restart is interrupted, its log kept. On CellB in Node and Bun scripts are off until the
// environment turns them on.

import assert from "node:assert/strict";
import { HOSTS, type Host, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Build, ListProblems, NewProject } from "@statewalker/fragment.build/api";
import { askPage } from "@statewalker/fragment.preview/pages";
import {
  ChangeData,
  ID,
  ListRuns,
  ListScripts,
  NOTES_TEMPLATE,
  QueryData,
  ReadRun,
  RunScript,
  type Schedule,
  type ScriptRun,
  type ScriptRunDetails,
  type ScriptsVersion,
  SetGrant,
  SetPage,
  SetSchedule,
  SetVariable,
  UseVersion,
} from "@statewalker/fragment.scripts/api";
import { ReadFile, Rename, WriteFile } from "@statewalker/system.files/api";
import { app } from "./build.ts";
import { RT, scriptsApp } from "./catalog.ts";

const host = process.argv[2] as Host;
if (!HOSTS.includes(host) || host === "node") throw new Error(`Unknown host "${host}"`);
/** A server's process, whose files and environment a script could read. */
const server = host === "cellb" || host === "bun";
const SWITCH = "STATEWALKER_SCRIPTS";
delete process.env[SWITCH];
process.env.SCRIPTS_TEST_SECRET = "secret";

const SITE = "resource://w/tools";
const SOURCES: Record<string, string> = {
  ".project/manifest.json": JSON.stringify({ name: "tools", natures: [ID] }),
  "package.json": JSON.stringify({ name: "tools", dependencies: { ms: "2.1.3" } }),
  "wait.ts":
    'import ms from "ms";\nexport default (text: string) => { console.log("wait", text); return ms(text); };\n',
  "look.ts": `import { env } from "cloudflare:workers";
export default async (urls: string[]) => ({
  env: Object.keys(env),
  secret: process.env.SCRIPTS_TEST_SECRET ?? null,
  auth: process.env.AUTH_SECRET_KEY ?? null,
  reached: await Promise.all(
    urls.map((url) => fetch(url).then(() => true, () => false)),
  ),
});
`,
  "lib/throw.ts":
    'export function check(n: number) {\n  if (n > 1) throw new RangeError("too many");\n}\n',
  "fail.ts": 'import { check } from "./lib/throw.ts";\n\nexport default (n: number) => check(n);\n',
  "never.ts":
    "export default async () => { while (true) await new Promise((r) => setTimeout(r, 50)); };\n",
  "loop.ts": "export default () => { while (true) {} };\n",
  "memory.ts": `export default async () => {
  const all = [];
  while (true) {
    all.push(new Array(1e6).fill(Math.random()));
    await new Promise((r) => setTimeout(r));
  }
};
`,
  "keep.ts": `export default async (n: number, { sql, blobs }: any) => {
  await sql("create table if not exists kept (n integer check (n > 0), b blob)");
  await sql.batch([["insert into kept values (?, ?)", n, new Uint8Array([n, 255])]]);
  await blobs.put("last", "n is " + n);
  const wrong = await sql.batch([
    ["insert into kept values (?, null)", 100],
    ["insert into kept values (?, null)", -1],
  ]).catch((e: Error) => e.message);
  const taken = await sql("select * from kv").catch((e: Error) => e.message);
  const rows = await sql\`select n, b from kept where n > ${0} order by rowid\`;
  return {
    wrong,
    taken,
    rows: rows.map((r: any) => [r.n, ...r.b]),
    blob: await (await blobs.get("last")).text(),
    list: (await blobs.list()).map((b: any) => [b.key, b.size]),
  };
};
`,
  "page.ts": `export default async (request: Request) =>
  new Response(request.method + ":" + (await request.text()), { status: 201 });
`,
  "act.ts": `export default async (_: unknown, { files, call, vars }: any) => {
  const no = (e: Error) => "no: " + e.message;
  return {
    manifest: await files.read(".project/manifest.json").catch(no),
    names: (await files.list("lib")).map((f: any) => f.path),
    wrote: await files.write("out/a.txt", vars.WORD).then(() => true, no),
    read: await (await files.read("out/a.txt"))?.text(),
    problems: await call("org.statewalker.build/problems", { project: "tools" }).then((r: any) => r.problems, no),
  };
};
`,
  "tick.ts": `export default async () => {
  for (let i = 0; ; i++) {
    console.log("tick", i);
    await new Promise((r) => setTimeout(r, 50));
  }
};
`,
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

await runOnHost(app, host, async (run) => {
  const say = (text: string) => console.log(`   ${text}`);
  console.log(`\nScripts on ${host}`);
  await run.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: scriptsApp.id,
    mounts: ["w"],
  });
  const seconds = (n: string) =>
    run.api("runtime", RT, "setSetting", `workspace://${RT}`, `${ID}/seconds`, n);
  await seconds("3");
  const command = <T>(c: { id: string }, args: object = {}) =>
    run.api("runtime", RT, "run", c.id, args) as Promise<T>;
  const script = (file: string, input?: unknown) =>
    command<ScriptRunDetails>(RunScript, { file, ...(input === undefined ? {} : { input }) });

  for (const [path, text] of Object.entries(SOURCES))
    await command(WriteFile, { uri: `${SITE}/${path}`, text });
  await command(Build, { project: "tools" });
  assert.deepEqual(await command(ListProblems, { project: "tools" }), { problems: [] });
  const { host: here } = await command<{ host: string }>(ListScripts);
  if (server) {
    assert.equal(here, "off");
    await assert.rejects(script("wait.ts", "1h"), /off on this server/);
    process.env[SWITCH] = "on";
    await run.restart();
    say("off until the operator turned them on");
  }
  assert.equal((await command<{ host: string }>(ListScripts)).host, "on");

  let started = Date.now();
  const first = await script("wait.ts", "2 days");
  assert.equal(first.answer, "172800000", JSON.stringify(first));
  assert.deepEqual(
    first.log.map((l) => l.text),
    ["wait 2 days"],
  );
  say(`the first run of the version: ${Date.now() - started} ms`);
  started = Date.now();
  await script("wait.ts", "1h");
  say(`the next: ${Date.now() - started} ms`);

  const thrown = await script("fail.ts", 2);
  assert.ok(thrown.error);
  const { stack, ...error } = thrown.error;
  // CellB on a server's process bundles loaded code anew, and keeps no places of it
  const place = server ? {} : { path: "lib/throw.ts", line: 2, column: 20 };
  assert.deepEqual(error, { message: "RangeError: too many", ...place }, JSON.stringify(thrown));
  say(`an error at its place: ${stack?.split("\n").join(" ")}`);

  // a tab's fetch is the browser's; wrangler dev's network is this machine's
  const inside = ["http://127.0.0.1:1/", "http://10.0.0.1/", "http://169.254.169.254/"];
  const look = await script("look.ts", host === "workerd" || host === "cellb" ? inside : []);
  assert.ok(look.answer);
  const seen = JSON.parse(look.answer);
  assert.deepEqual(seen.env, []);
  assert.ok(!seen.reached.includes(true), look.answer);
  // CellB on a server's process says it hides nothing of it: why they are off there
  if (!server) assert.deepEqual([seen.secret, seen.auth], [null, null]);
  say(`it reaches: ${look.answer}`);

  for (const file of ["never.ts", "loop.ts"]) {
    started = Date.now();
    const ended = await script(file);
    assert.equal(ended.state, "failed");
    say(`${file}: ${ended.error?.message} (${Date.now() - started} ms)`);
    assert.equal((await script("wait.ts", "1h")).state, "ok");
  }
  // a tab has no limit to give a Worker, and wrangler dev gives none (Cloudflare does)
  if (host !== "browser" && host !== "cloudflare") {
    const full = await script("memory.ts");
    say(`memory.ts: ${full.state}, ${full.error?.message}`);
    assert.equal(full.state, "failed");
    assert.equal((await script("wait.ts", "1h")).state, "ok");
  }

  const keep = async (n: number) => {
    const { answer, ...rest } = await script("keep.ts", n);
    assert.ok(answer, JSON.stringify(rest));
    const { wrong, taken, ...kept } = JSON.parse(answer);
    assert.match(wrong, /constraint/i);
    assert.match(taken, /the platform's own/);
    return kept;
  };
  assert.deepEqual(await keep(1), { rows: [[1, 1, 255]], blob: "n is 1", list: [["last", 6]] });

  // the project's files, and what the grant lets it do more
  const act = async () => {
    const { answer, ...rest } = await script("act.ts");
    assert.ok(answer, JSON.stringify(rest));
    const { manifest, names, ...did } = JSON.parse(answer);
    assert.match(manifest, /^no: .*closed to scripts/);
    assert.deepEqual(names, ["lib/throw.ts"]);
    return did;
  };
  await command(SetVariable, { name: "WORD", value: "é" });
  const refused = await act();
  assert.match(refused.wrote, /^no: /);
  assert.match(refused.problems, /^no: /);
  await command(SetGrant, { folder: "out", commands: [ListProblems.id] });
  assert.deepEqual(await act(), { wrote: true, read: "é", problems: [] });
  await command(SetGrant);
  assert.match((await act()).wrote, /^no: /);
  say("files written and a command run under the grant alone");

  // a tab's edge is behind its page: Code studio's screenshots show it there
  if (run.edge) {
    const { fetch, login } = run.edge;
    const token = await login("alice");
    await command(SetPage, { file: "page.ts" });
    const answer = await askPage(
      async (path, { method, headers, body }) =>
        fetch(
          new Request(`http://local/runtimes/${RT}/fragments/${ID}/${path}`, {
            method,
            headers: { ...headers, authorization: `Bearer ${token}` },
            body: body as BodyInit,
          }),
        ),
      { project: SITE, file: `${SITE}/page.ts` },
      new Request("http://ps-x.localhost/", { method: "POST", body: "é" }),
    );
    assert.deepEqual([answer.status, await answer.text()], [201, "POST:é"]);
    say("a request to the page, answered");
  }

  // a schedule outlives a restart, and the host's alarm runs it with nobody there; then a restart in
  // the middle of that run, longer than a server waits for its requests to end
  await seconds("60");
  const { next } = await command<Schedule>(SetSchedule, { file: "tick.ts", every: "1 minute" });
  assert.ok(next);
  await run.restart();
  // a tab's schedules run while its page is open, which has its runtime awake
  if (host === "browser") await command(ReadFile, { uri: `${SITE}/tick.ts` });
  await wait(next - Date.now() + 1500);
  const ticks = async () =>
    (await command<{ runs: ScriptRun[] }>(ListRuns, { file: "tick.ts" })).runs;
  let cut: ScriptRun | undefined;
  for (let i = 0; i < 100 && !cut; i++) {
    // (a connection kept that long may be closed by the host)
    cut = (await ticks().catch(() => [])).find((r) => r.state === "running");
    await wait(50);
  }
  assert.ok(cut?.scheduled, "the schedule did not run");
  assert.ok(cut.started - next < 5000, `it ran ${cut.started - next} ms late`);
  say(`run by its schedule, ${cut.started - next} ms after it was due`);
  await wait(300);
  await run.restart();
  const after = await command<ScriptRunDetails>(ReadRun, { run: cut.id });
  assert.equal(after.state, "interrupted", JSON.stringify(after));
  assert.ok(after.log.length > 0);
  // not tried again; the next time was kept before it ran
  assert.equal((await ticks()).length, 1);
  const { schedules } = await command<{ schedules: Schedule[] }>(ListScripts);
  assert.equal(schedules[0]?.next, next + 60_000);
  await command(SetSchedule, { file: "tick.ts", on: false });
  assert.equal((await command<ScriptRunDetails>(ReadRun, { run: first.id })).answer, first.answer);
  assert.equal((await script("wait.ts", "1h")).answer, "3600000");
  // the data outlives a restart and a new version of the scripts
  const { version } = await command<{ version: string }>(ListScripts);
  await command(WriteFile, {
    uri: `${SITE}/keep.ts`,
    text: `${SOURCES["keep.ts"]}console.log("newer");\n`,
  });
  await command(Build, { project: "tools" });
  assert.notEqual((await command<{ version: string }>(ListScripts)).version, version);
  // back to the version before, by one command
  assert.equal((await command<ScriptsVersion>(UseVersion, { version })).id, version);
  assert.equal((await script("wait.ts", "1h")).version, version);
  await command(UseVersion);
  assert.notEqual((await script("wait.ts", "1h")).version, version);
  const two = [
    [1, 1, 255],
    [2, 2, 255],
  ];
  assert.deepEqual(await keep(2), { rows: two, blob: "n is 2", list: [["last", 6]] });
  const { rows } = await command<{ rows: unknown }>(QueryData, { sql: "select n from kept" });
  assert.deepEqual(rows, [{ n: 1 }, { n: 2 }]);
  say("rows and a blob kept over a restart and a new version");

  // a mistake leaves the last good version in use, till it is corrected
  const waits = (text: string) => command(WriteFile, { uri: `${SITE}/wait.ts`, text });
  await waits("export default () => {");
  await command(Build, { project: "tools" });
  const { problems } = await command<{ problems: unknown[] }>(ListProblems, { project: "tools" });
  assert.ok(problems.length > 0);
  assert.equal((await script("wait.ts", "1h")).answer, "3600000");
  await waits("export default () => 'mended';\n");
  await command(Build, { project: "tools" });
  assert.equal((await script("wait.ts")).answer, '"mended"');
  say("a mistake leaves the last good version in use");

  // a project of the template, its folder renamed: it keeps its data, also over a restart
  await command(NewProject, { uri: "resource://w", name: "mine", template: NOTES_TEMPLATE });
  const mine = { project: "resource://w/mine" };
  const listed = await command<{ page?: string; schedules: Schedule[] }>(ListScripts, mine);
  assert.equal(listed.page, "main.ts");
  assert.deepEqual(
    listed.schedules.map(({ file, on }) => [file, on]),
    [["digest.ts", false]],
  );
  const digest = (project: string) =>
    command<ScriptRunDetails>(RunScript, { project, file: "digest.ts" });
  assert.equal((await digest(mine.project)).answer, "[]");
  await command(ChangeData, { ...mine, sql: "insert into notes values ('tea', 5)" });
  await command(Rename, { uri: mine.project, name: "ours" });
  await run.restart();
  assert.equal((await digest("resource://w/ours")).answer, '["tea"]');
  say("a project of the template, renamed: its data went with it");
  say(`cut off by a restart: ${after.state}, ${after.log.length} lines of its log kept`);
});
console.log("\nOK");
process.exit(0);
