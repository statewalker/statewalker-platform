// Three users of one server, each in a kitchen sink of their own, all working at the same time.
//
// alice, bob and carol open the same application, and give everything THE SAME NAMES: the runtime
// (`<user>/desk`), the mounts, the projects, the files, the scripts, the deployment. Only what they
// write differs: every text holds a mark that names its owner, `mk.<user>.<rest>`. Whatever the
// server keeps under a name alone, and not under a runtime's, mixes them up. Beside them, each has
// files whose names hold their mark: what is kept of a file without its text shows whose it is.
//
// Everything a user receives, replies and frames alike, is searched for the marks of the others,
// and so is every Durable Object's database on the server's disk. The steps: the runtimes and what
// each mounts; the same work in all three at once, through most fragments; what each has then is
// their own; none gets into another's; the objects on the disk; what one deletes stays the others';
// a restart.

import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { runtimePrefix } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { kitchenSinkApp } from "../application.ts";
import samples from "../web/assets/samples/index.json" with { type: "json" };
import { root } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the commands' answers, as JSON
type Json = any;

const USERS = ["alice", "bob", "carol"] as const;
type User = (typeof USERS)[number];

const NOTES = "resource://notes";
const OWN = "resource://own";
const OFFER = `${NOTES}/documents/roof-offer.docx`;

const mark = (user: string, rest: string) => `mk.${user}.${rest}`;
/** The users whose marks are in `text`. */
const ownersIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/mk\.(alice|bob|carol)\./g)].map(([, user]) => user as string)),
];
const othersIn = (user: string, text: string) => ownersIn(text).filter((owner) => owner !== user);

/** The same script for everybody: it keeps what it is given in a variable of its module and in its
 * database, and answers both, with its project's variable. */
const COUNTER = `import type { ScriptContext } from "@statewalker/fragment.scripts/api";
const seen: string[] = [];
export default async (text: string, { sql, vars, files }: ScriptContext) => {
  seen.push(text);
  await sql("create table if not exists said (id integer primary key, text)");
  await sql\`insert into said (text) values (\${text})\`;
  const own = await (await files.read("own.txt"))?.text();
  return { seen, who: vars.WHO, own, kept: await sql("select text from said order by id") };
};
`;

async function until<T>(what: string, ask: () => Promise<T>, done: (found: T) => boolean) {
  for (const end = Date.now() + 90_000; ; await new Promise((r) => setTimeout(r, 250))) {
    const found = await ask();
    if (done(found)) return found;
    if (Date.now() > end) throw new Error(`${what}: still ${JSON.stringify(found).slice(0, 500)}`);
  }
}

/** A stand-in for a model's provider (OpenAI's API): it repeats what the person said. It notes who
 * asked, by the key the request came with, and whose marks the request holds. */
async function standInModel() {
  const asked: { key: string; owners: string[] }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    asked.push({ key: req.headers.authorization ?? "", owners: ownersIn(body) });
    const { messages = [], stream } = JSON.parse(body || "{}") as Json;
    const said = JSON.stringify(messages.findLast((m: Json) => m.role === "user")?.content ?? "");
    const content = `You said: ${said.match(/mk\.\w+\.said-\d+/g)?.at(-1)}`;
    // long enough that the users' turns overlap
    await new Promise((r) => setTimeout(r, 300));
    const head = { id: "x", created: 1, model: "stand-in" };
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    if (!stream) {
      const message = { role: "assistant", content };
      const choices = [{ index: 0, message, finish_reason: "stop" }];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...head, object: "chat.completion", choices, usage }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: object, finish_reason: string | null, more = {}) => {
      const choices = [{ index: 0, delta, finish_reason }];
      const chunk = { ...head, object: "chat.completion.chunk", choices, ...more };
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    };
    send({ role: "assistant", content }, null);
    send({}, "stop", { usage });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { asked, endpoint: `http://127.0.0.1:${port}/v1`, close: () => server.close() };
}

/** A user in their runtime: their calls and connections, all they receive checked. */
class Session {
  readonly user: User;
  readonly runtime: string;
  /** Their folder on the server's disk, mounted as "own". */
  readonly folder: string;
  view?: Subscriber;
  replies = 0;
  frames = 0;
  marks = 0;
  readonly leaks: string[] = [];
  readonly #run: HostRun;
  #token = "";

  constructor(user: User, run: HostRun) {
    this.user = user;
    this.runtime = `${user}/desk`;
    this.folder = `${root}data/users/${user}`;
    this.#run = run;
  }

  #received(from: string, text: string) {
    this.marks += text.match(/mk\./g)?.length ?? 0;
    for (const owner of othersIn(this.user, text))
      this.leaks.push(`${this.user} got ${owner}'s from ${from}: ${text.slice(0, 300)}`);
  }

  async signIn() {
    this.#token = (await this.#run.edge?.login(this.user)) as string;
  }

  /** A page's connections: its views, under the same id for every user, and its events. */
  async connect() {
    const open = async (kind: "runtime" | "events") => {
      const port = await this.#run.connect(this.runtime, kind, this.#token);
      port.addEventListener("message", (e: { data: unknown }) => {
        this.frames++;
        this.#received(kind, typeof e.data === "string" ? e.data : JSON.stringify(e.data));
      });
      return port;
    };
    this.view = new Subscriber("tab", await open("runtime"));
    ((await open("events")) as { start?(): void }).start?.();
  }

  /** The model their agents use, with a key of their own, kept in their vault. */
  async useModel(endpoint: string) {
    const { header } = await createVault("pw");
    await this.#run.api("profile", this.user, "vaultCreate", header);
    const noFiles = async () => {
      throw new Error("no storages here");
    };
    const port = await this.#run.connect(this.runtime, "storage", this.#token);
    servePageFiles(
      port as never,
      noFiles,
      vaultAgent(async () => "pw"),
    );
    await this.run("system.agents/set-key", { key: this.mark("key") });
    const settings = { provider: "openai", endpoint, model: "stand-in", "fast-model": "stand-in" };
    for (const [key, value] of Object.entries(settings))
      await this.run("system.workbench/set-setting", {
        key: `system.agents/${key}`,
        value,
        scope: "user",
      });
  }

  /** `path` of `runtime`, their own unless told: its status and its text. */
  async request(path: string, init: RequestInit = {}, runtime = this.runtime) {
    const res = (await this.#run.edge?.fetch(
      new Request(`http://local${runtimePrefix(runtime)}/${path}`, {
        ...init,
        headers: { authorization: `Bearer ${this.#token}` },
      }),
    )) as Response;
    const text = await res.text();
    this.replies++;
    this.#received(path, text);
    return { status: res.status, text };
  }

  call(method: string, args: unknown[], runtime?: string) {
    const init = { method: "POST", body: JSON.stringify({ args }) };
    return this.request(`api/${method}`, init, runtime);
  }

  /** A command of their runtime: its value. */
  async run(id: string, args: object = {}): Promise<Json> {
    const { status, text } = await this.call("run", [id, args]);
    assert.equal(status, 200, `${this.user}: ${id} ${JSON.stringify(args).slice(0, 200)}: ${text}`);
    return JSON.parse(text).value;
  }

  mark(rest: string) {
    return mark(this.user, rest);
  }

  async read(uri: string): Promise<string> {
    return (await this.run("system.files/read", { uri })).text;
  }

  /** A setting of their runtime, as it stands (a debug route). */
  setting(key: string): Promise<Json> {
    return this.#run.api("runtime", this.runtime, "setting", `workspace://${this.runtime}`, key);
  }

  write(uri: string, text: string) {
    return this.run("system.files/write", { uri, text });
  }
}

/** What each fragment of the work does for a user: the names are everybody's, the marks theirs. */
const WORK: Record<string, (s: Session) => Promise<unknown>> = {
  async "files of the same names, in three storages"(s) {
    for (let n = 0; n < 10; n++)
      for (const at of [NOTES, OWN, "resource://box"]) {
        const text = `# Plan ${n}\n\n${s.mark(`plan-${n}`)} at ${at}\n`;
        await s.write(`${at}/work/plan.md`, text);
        assert.equal(await s.read(`${at}/work/plan.md`), text);
      }
  },
  async "the clipboard"(s) {
    // a file's name tells whose it is: a clipboard holds names, not texts
    const name = `${s.mark("clip")}.txt`;
    await s.write(`${NOTES}/clip/from/${name}`, s.mark("clip"));
    await s.run("system.files/new-folder", { uri: `${NOTES}/clip`, name: "to" });
    for (let n = 0; n < 5; n++) {
      await s.run("system.files/copy", { uris: [`${NOTES}/clip/from/${name}`] });
      await new Promise((r) => setTimeout(r, 50));
      await s.run("system.files/paste", { uri: `${NOTES}/clip/to`, onClash: "replace" });
      assert.equal(await s.read(`${NOTES}/clip/to/${name}`), s.mark("clip"));
    }
  },
  async "a Word document and its versions"(s) {
    await s.run("org.statewalker.doc-versions/save", { uri: OFFER, name: s.mark("first") });
    const edits = [{ do: "replace", old: "30 April", new: s.mark("date") }];
    await s.run("system.files/edit-document", { uri: OFFER, edits });
    await s.run("org.statewalker.doc-versions/save", { uri: OFFER, name: s.mark("second") });
    const { markdown } = await s.run("system.files/read-document", { uri: OFFER });
    assert.ok(
      markdown.includes(s.mark("date").replaceAll(".", "\\.")) || markdown.includes(s.mark("date")),
      markdown,
    );
    const { versions } = await s.run("org.statewalker.doc-versions/versions", { uri: OFFER });
    assert.equal(versions.length, 2);
  },
  async "a project tested, built, committed and deployed"(s) {
    const project = `${NOTES}/web`;
    const greet = `${project}/src/greet.ts`;
    await s.write(greet, `${await s.read(greet)}\nexport const OF = "${s.mark("built")}";\n`);
    const index = `${project}/index.html`;
    await s.write(index, `${await s.read(index)}\n<!-- ${s.mark("page")} -->\n`);
    const tests = await s.run("org.statewalker.build-tests/run", { project: "web" });
    assert.deepEqual([tests.passed, tests.failed], [4, 0], `${s.user}'s tests`);
    const { builds } = await s.run("org.statewalker.build/build", { project: "web" });
    assert.deepEqual(
      builds.filter((b: Json) => b.state !== "ok"),
      [],
    );
    await s.run("org.statewalker.git/init", { project });
    await s.run("org.statewalker.git/commit", { project, message: s.mark("commit") });
    const { commits } = await s.run("org.statewalker.git/log", { project });
    assert.deepEqual(
      commits.map((c: Json) => c.message.trim()),
      [s.mark("commit")],
    );
    await s.run("org.statewalker.deploy/deploy", { project: "web", name: "web" });
  },
  async "a script with a variable in its module"(s) {
    await s.write(`${NOTES}/tools/counter.ts`, COUNTER);
    await s.write(`${NOTES}/tools/own.txt`, s.mark("script-file"));
    await s.run("org.statewalker.build/build", { project: "tools" });
    const value = s.mark("variable");
    await s.run("org.statewalker.scripts/set-variable", { project: "tools", name: "WHO", value });
    for (let n = 0; n < 4; n++) {
      const script = { project: "tools", file: "counter.ts", input: s.mark(`run-${n}`) };
      const run = await s.run("org.statewalker.scripts/run", script);
      assert.equal(run.state, "ok", JSON.stringify(run));
      const { runs } = await s.run("org.statewalker.scripts/runs", { project: "tools" });
      const read = { project: "tools", run: runs[0].id };
      const { status, text } = await s.call("run", ["org.statewalker.scripts/read-run", read]);
      assert.equal(status, 200, text);
      for (const own of [s.mark(`run-${n}`), value, s.mark("script-file")])
        assert.ok(text.includes(own), `${s.user}'s run has no ${own}: ${text}`);
    }
  },
  async "a folder kept the same on another storage"(s) {
    await s.write(`${NOTES}/cabin/diary.md`, `# Diary\n\n${s.mark("diary")}\n`);
    const pair = { a: `${NOTES}/cabin`, b: "resource://box/cabin", create: true };
    await s.run("org.statewalker.folder-sync/pair", pair);
    const copy = "resource://box/cabin/diary.md";
    const read = () => s.read(copy).catch(() => "");
    await until("the copy", read, (text) => text.includes(s.mark("diary")));
  },
  async "notes, todos, a collection and a setting"(s) {
    for (let n = 0; n < 5; n++) {
      await s.run("org.statewalker.notes/add", { text: s.mark(`note-${n}`) });
      await s.run("org.statewalker.todos/add", { text: s.mark(`todo-${n}`) });
    }
    const collection = { title: s.mark("collection"), files: [`${NOTES}/cabin`] };
    await s.run("org.statewalker.collections/make", collection);
    const folder = { key: "org.statewalker.notes/daily-folder", value: s.mark("daily") };
    await s.run("system.workbench/set-setting", folder);
  },
  async "a process that waits for its owner"(s) {
    const params = { employee: s.mark("employee") };
    await s.run("org.statewalker.fsm-process/start", { process: "LeaveRequest", params });
  },
  async "a chat with an agent, on a key of one's own"(s) {
    const { id } = await s.run("org.statewalker.chat/new", { title: s.mark("chat") });
    for (let n = 0; n < 3; n++) {
      const said = await s.run("org.statewalker.chat/send", { id, text: s.mark(`said-${n}`) });
      assert.ok(
        JSON.stringify(said).includes(`You said: ${s.mark(`said-${n}`)}`),
        JSON.stringify(said),
      );
    }
    await s.run("org.statewalker.assistant/history");
  },
  async "what the other fragments keep"(s) {
    await s.run("org.statewalker.peershare/set-name", { name: s.mark("sharer") });
    await s.run("org.statewalker.notes-export/export");
    await s.run("org.statewalker.typescript/symbols", { uri: `${NOTES}/web/src/greet.ts` });
    for (const id of ["system.help/find", "system.peers/list", "system.fragments/repositories"])
      await s.run(id, id === "system.help/find" ? { query: "versions" } : {});
    for (const id of ["wiki/snapshots", "file-sync/list", "reports/list", "mcp-servers/list"])
      await s.run(`org.statewalker.${id}`);
  },
  async views(s) {
    await s.run("org.statewalker.notes/show");
    await s.run("org.statewalker.todos/show");
    await s.run("system.explorer/show-explorer");
    await s.run("system.files/open", { uri: `${NOTES}/welcome.md` });
  },
};

/** All that is there of a user's work, as they are told it: compared after each later step. */
async function everything(s: Session) {
  const run = (id: string, args?: object) => s.run(id, args);
  const { items } = await run("org.statewalker.todos/list");
  const { notes } = await run("org.statewalker.notes/list");
  return {
    todos: items,
    notes: notes.map((n: Json) => n.text).sort(),
    chats: await run("org.statewalker.chat/list"),
    collections: (await run("org.statewalker.collections/list")).collections.map(
      (c: Json) => c.title,
    ),
    runs: (await run("org.statewalker.fsm-process/runs")).map((r: Json) => [r.process, r.status]),
    deployments: (await run("org.statewalker.deploy/list")).deployments.map((d: Json) => [
      d.name,
      d.release,
    ]),
    said: (
      await run("org.statewalker.scripts/query-data", {
        project: "tools",
        sql: "select text from said order by id",
      })
    ).rows,
    commits: (await run("org.statewalker.git/log", { project: `${NOTES}/web` })).commits.map(
      (c: Json) => c.message.trim(),
    ),
    versions: (await run("org.statewalker.doc-versions/versions", { uri: OFFER })).versions.map(
      (v: Json) => v.name,
    ),
    files: await Promise.all(
      [NOTES, OWN, "resource://box"].map((at) => s.read(`${at}/work/plan.md`)),
    ),
    copy: await s.read("resource://box/cabin/diary.md"),
    projects: (await run("system.files/projects")).projects.map((p: Json) => p.uri),
    folder: await s.setting("org.statewalker.notes/daily-folder"),
  };
}

/** A Durable Object's database on the server's disk: whose it is, and whose marks it holds. */
interface DiskObject {
  file: string;
  kind: string;
  runtime?: string;
  fragment?: string;
  key?: string;
  owners: string[];
}
/** Every Durable Object's database under `data`, its marks looked for in its bytes. */
function objectsOn(data: string): DiskObject[] {
  const files = readdirSync(data, { recursive: true, encoding: "utf8" });
  return files
    .filter((f) => f.endsWith(".sqlite") && !f.endsWith("metadata.sqlite"))
    .map((file) => {
      const db = new DatabaseSync(`${data}/${file}`, { readOnly: true, readBigInts: true });
      let text = "";
      let self: { appRuntime?: string; fragmentId?: string; key?: string } = {};
      try {
        const tables = db.prepare("select name from sqlite_master where type = 'table'").all();
        for (const { name } of tables as { name: string }[]) {
          let rows: unknown[][];
          try {
            rows = db.prepare(`select * from "${name}"`).all().map(Object.values);
          } catch {
            continue; // a virtual table whose module is not here: its own tables hold its rows
          }
          for (const v of rows.flat())
            text += `${v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v}\n`;
          const kept = name === "kv" && rows.find(([key]) => key === "_self")?.[1];
          if (kept) self = JSON.parse(String(kept));
        }
      } finally {
        db.close();
      }
      // and what a deleted row left in its pages
      text += readFileSync(`${data}/${file}`, "latin1");
      return {
        file,
        kind: file.split("/")[0]?.replace(/^kitchen-sink-/, "") ?? "",
        ...(self.appRuntime ? { runtime: self.appRuntime, fragment: self.fragmentId } : {}),
        ...(self.key !== undefined ? { key: self.key } : {}),
        owners: ownersIn(text),
      };
    });
}

/** `data`: the folder where the host keeps its Durable Objects. */
export async function usersScenario(run: HostRun, data: string) {
  const sessions = USERS.map((user) => new Session(user, run));
  const all = <T>(work: (s: Session) => Promise<T>) => Promise.all(sessions.map(work));
  const model = await standInModel();
  const onDisk = run.host !== "workerd";
  const noLeaks = (when: string) => {
    const leaks = sessions.flatMap((s) => s.leaks);
    assert.equal(
      leaks.length,
      0,
      `${when}: ${leaks.length} leaks:\n${leaks.slice(0, 10).join("\n")}`,
    );
  };

  console.log("\n1. Three users open the application, and mount their files under the same names");
  await all(async (s) => {
    rmSync(s.folder, { recursive: true, force: true });
    mkdirSync(s.folder, { recursive: true });
    writeFileSync(`${s.folder}/mine.md`, `# Mine\n\n${s.mark("from-disk")}\n`);
    await s.signIn();
    const app = { id: s.runtime, owner: s.user, application: kitchenSinkApp.id };
    const made = await s.call("create", [app]);
    assert.equal(made.status, 200, made.text);
    await s.connect();
    // a folder of theirs on the server's disk, where the host reaches it; else a storage of theirs
    await s.run("system.files/mount", {
      name: "own",
      ...(onDisk ? { backend: "node", root: s.folder } : { backend: "sqlite", root: "own" }),
    });
    if (!onDisk) await s.write(`${OWN}/mine.md`, `# Mine\n\n${s.mark("from-disk")}\n`);
    await s.run("system.files/mount", { name: "box", backend: "sqlite", root: "box" });
    assert.ok((await s.read(`${OWN}/mine.md`)).includes(s.mark("from-disk")));
    await s.useModel(model.endpoint);
    for (const path of samples) {
      const base64 = readFileSync(`${root}web/assets/samples/${path}`).toString("base64");
      await s.run("system.files/write", { uri: `${NOTES}/${path}`, base64 });
    }
    // and in every folder a file whose name is theirs, for what is kept of files by name alone
    for (const folder of ["cabin", "data", "documents", "lab", "tools", "web", "web/src"])
      await s.write(`${NOTES}/${folder}/${s.mark("named")}.md`, `# ${s.mark("named")}\n`);
  });
  noLeaks("the mounts");

  console.log("2. They do the same work at the same time");
  const started = performance.now();
  const spans: { user: string; from: number; to: number }[] = [];
  await all((s) =>
    Promise.all(
      Object.entries(WORK).map(async ([what, work]) => {
        const from = performance.now();
        await work(s).catch((e) => {
          throw new Error(`${s.user}, ${what}: ${e.message}`, { cause: e });
        });
        spans.push({ user: s.user, from, to: performance.now() });
      }),
    ),
  );
  // all three were at work until the first was done
  const ends = USERS.map((u) => Math.max(...spans.filter((x) => x.user === u).map((x) => x.to)));
  const together = Math.min(...ends) - started;
  for (const what of Object.keys(WORK)) console.log(`   ${what}`);
  console.log(
    `   ${Math.round(together)} ms with all three at work, of ${Math.round(Math.max(...ends) - started)}`,
  );
  noLeaks("the work");
  model.close();
  assert.ok(model.asked.length >= 3 * USERS.length, "the agents asked the model");
  for (const { key, owners } of model.asked)
    assert.deepEqual(owners, ownersIn(`${key}.`), `a request with ${key}`);

  console.log("3. Each has all of their own, and nothing else");
  const had = await all(everything);
  for (const [n, s] of sessions.entries()) {
    const has = had[n] as Awaited<ReturnType<typeof everything>>;
    const five = (what: string) => [0, 1, 2, 3, 4].map((i) => s.mark(`${what}-${i}`));
    assert.deepEqual(has.todos, five("todo"));
    assert.deepEqual(has.notes, five("note"));
    assert.deepEqual(has.collections, [s.mark("collection")]);
    assert.equal(has.runs.length, 1);
    assert.ok(JSON.stringify(has.folder).includes(s.mark("daily")), JSON.stringify(has.folder));
    assert.deepEqual(has.deployments, [["web", "1"]]);
    assert.deepEqual(
      has.said.flat().map((r: Json) => r.text ?? r),
      [0, 1, 2, 3].map((i) => s.mark(`run-${i}`)),
    );
    if (onDisk)
      assert.deepEqual(ownersIn(readFileSync(`${s.folder}/work/plan.md`, "utf8")), [s.user]);
    await (s.view as Subscriber).until(
      () =>
        s.view
          ?.surfaces()
          .some((id) => JSON.stringify(s.view?.model(id)).includes(s.mark("note-4"))),
      30_000,
    );
  }
  noLeaks("the results");

  console.log("4. None gets into another's application");
  for (const s of sessions)
    for (const other of sessions.filter((o) => o !== s)) {
      const read = ["system.files/read", { uri: `${OWN}/mine.md` }];
      const add = ["org.statewalker.todos/add", { text: s.mark("intruder") }];
      for (const args of [read, add])
        assert.equal((await s.call("run", args, other.runtime)).status, 403);
      const content = `content?uri=${encodeURIComponent(`${OWN}/mine.md`)}`;
      assert.equal((await s.request(content, {}, other.runtime)).status, 403);
      const token = await run.edge?.login(s.user);
      await assert.rejects(run.connect(other.runtime, "runtime", token));
      await assert.rejects(run.connect(other.runtime, "events", token));
    }
  noLeaks("the refusals");

  {
    console.log("5. On the server's disk, each fragment has a Durable Object per user");
    const objects = objectsOn(data);
    const mixed = objects.filter((o) => o.owners.length > 1);
    assert.deepEqual(mixed, [], "a database with the marks of two users");
    const named = objects.filter((o) => o.runtime);
    for (const o of named)
      assert.ok(
        o.owners.every((u) => o.runtime === `${u}/desk`),
        `${JSON.stringify(o)}`,
      );
    const main = named.filter((o) => o.key === undefined);
    const fragments = [...new Set(main.map((o) => o.fragment))].sort();
    for (const id of fragments)
      assert.deepEqual(
        main
          .filter((o) => o.fragment === id)
          .map((o) => o.runtime)
          .sort(),
        USERS.map((u) => `${u}/desk`),
        `the objects of ${id}`,
      );
    assert.equal(new Set(objects.map((o) => o.file)).size, objects.length);
    const marked = objects.filter((o) => o.owners.length).length;
    console.log(
      `   ${fragments.length} fragments, ${main.length} objects, ${named.length - main.length} more by key (runs, projects)`,
    );
    console.log(
      `   ${objects.length} databases in all; ${marked} hold marks, each of one user only`,
    );
    console.log(`   ${fragments.map((f) => f?.replace("org.statewalker.", "")).join(", ")}`);
  }

  console.log("6. What alice deletes, bob and carol keep");
  const [alice, bob, carol] = sessions as [Session, Session, Session];
  const keep = async (s: Session, n: number) => assert.deepEqual(await everything(s), had[n]);
  await Promise.all([
    (async () => {
      for (const at of [NOTES, OWN, "resource://box"])
        await alice.run("system.files/delete", { uris: [`${at}/work`], confirm: false });
      await alice.run("org.statewalker.todos/clear");
      await alice.run("org.statewalker.deploy/remove", { deployment: "web", confirm: false });
      await alice.run("system.files/unmount", { name: "box", confirm: false });
    })(),
    keep(bob, 1),
    keep(carol, 2),
  ]);
  await Promise.all([keep(bob, 1), keep(carol, 2)]);
  assert.deepEqual((await alice.run("org.statewalker.todos/list")).items, []);
  noLeaks("the deletions");

  console.log("7. After a restart, each is where they were");
  await run.restart();
  await all((s) => s.connect());
  await Promise.all([keep(bob, 1), keep(carol, 2)]);
  noLeaks("the restart");

  const sum = (of: (s: Session) => number) => sessions.reduce((n, s) => n + of(s), 0);
  for (const s of sessions) assert.ok(s.marks > 100, `${s.user} received nothing to check`);
  console.log(
    `\n${sum((s) => s.replies)} replies and ${sum((s) => s.frames)} frames, with ${sum((s) => s.marks)} marks: none of another user`,
  );
}
