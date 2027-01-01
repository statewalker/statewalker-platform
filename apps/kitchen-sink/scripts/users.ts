// Several applications of one server at work at the same time, each in a runtime of its own:
//
//   users         alice, bob and carol, each in a kitchen sink, `<user>/desk`
//   applications  two accounts, alice and bob, each in three applications at once: the notes,
//                 `<user>/notes`, the code studio, `<user>/studio`, and the kitchen sink,
//                 `<user>/kitchen` (scripts/applications.ts has the three on one server)
//
// Everybody gives everything THE SAME NAMES: the mounts, the projects, the files, the scripts, the
// deployment. Only what is written differs: every text holds a mark that names its owner,
// `mk.<owner>.<rest>`, where the owner is the user or, with several applications, the user and the
// application (`alice-notes`). Whatever the server keeps under a name alone, and not under a
// runtime's, mixes them up; so does, between the applications of one account, what it keeps under
// the user's. Beside them, each has files whose names hold their mark: what is kept of a file
// without its text shows whose it is.
//
// Everything a session receives, replies and frames alike, is searched for the marks of the others,
// and so is every Durable Object's database on the server's disk. What an account has in all its
// applications (its model, its keys, the folders of the server's disk it mounts) is marked with the user alone. The steps: the runtimes and
// what each mounts; the work of all at once, through most fragments; what each has then is their
// own; no user gets into another's; the objects on the disk; what one deletes stays the others'; a
// restart.

import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { runtimePrefix } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import type { Application } from "@statewalker/core.sdk";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { ID as BUILD_TESTS } from "@statewalker/fragment.build-tests/api";
import { ID as CHAT } from "@statewalker/fragment.chat/api";
import { ID as COLLECTIONS } from "@statewalker/fragment.collections/api";
import { ID as DEPLOY } from "@statewalker/fragment.deploy/api";
import { ID as DOC_VERSIONS } from "@statewalker/fragment.doc-versions/api";
import { ID as EXTRACTIONS } from "@statewalker/fragment.extractions/api";
import { ID as FILE_SYNC } from "@statewalker/fragment.file-sync/api";
import { ID as FOLDER_SYNC } from "@statewalker/fragment.folder-sync/api";
import { ID as FSM_PROCESS } from "@statewalker/fragment.fsm-process/api";
import { ID as GIT } from "@statewalker/fragment.git/api";
import { ID as NOTES_ID } from "@statewalker/fragment.notes/api";
import { ID as NOTES_EXPORT } from "@statewalker/fragment.notes-export/api";
import { ID as REPORTS } from "@statewalker/fragment.reports/api";
import { ID as SCRIPTS } from "@statewalker/fragment.scripts/api";
import { ID as SEARCH } from "@statewalker/fragment.search/api";
import { ID as SQL } from "@statewalker/fragment.sql-tables/api";
import { ID as TODOS } from "@statewalker/fragment.todos/api";
import { ID as WIKI } from "@statewalker/fragment.wiki/api";
import { codeStudioApp } from "../../code-studio/application.ts";
import { notesApp } from "../../notes/application.ts";
import { kitchenSinkApp } from "../application.ts";
import samples from "../web/assets/samples/index.json" with { type: "json" };
import { root } from "./build.ts";

// biome-ignore lint/suspicious/noExplicitAny: the commands' answers, as JSON
type Json = any;

/** Who works in what: a user, an application and its runtime, `<user>/<name>`. */
export interface Place {
  user: string;
  name: string;
  application: Application;
  /** Whose its marks are: the user's, or the user's in this application. */
  owner: string;
}

export const THREE_USERS: Place[] = ["alice", "bob", "carol"].map((user) => ({
  user,
  name: "desk",
  application: kitchenSinkApp,
  owner: user,
}));

export const TWO_ACCOUNTS: Place[] = ["alice", "bob"].flatMap((user) =>
  Object.entries({ notes: notesApp, studio: codeStudioApp, kitchen: kitchenSinkApp }).map(
    ([name, application]) => ({ user, name, application, owner: `${user}-${name}` }),
  ),
);

const NOTES = "resource://notes";
const OWN = "resource://own";
const OFFER = `${NOTES}/documents/roof-offer.docx`;

const mark = (owner: string, rest: string) => `mk.${owner}.${rest}`;
/** The owners of the marks in `text`, which Markdown and JSON may have escaped. */
const ownersIn = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/mk\\*\.((?:alice|bob|carol)(?:\\*-[a-z]+)?)\\*\./g)].map(([, owner]) =>
      (owner as string).replaceAll("\\", ""),
    ),
  ),
];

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

/** `work`, or an error once it took longer than `ms`. */
function within(work: Promise<unknown>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise((_, no) => {
    timer = setTimeout(() => no(new Error(`not done in ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** A stand-in for a model's provider (OpenAI's API): it repeats what the person said. It notes who
 * asked, by the key the request came with, and whose marks the request holds. */
async function standInModel() {
  const asked: { key: string; owners: string[] }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const { model, ...request } = JSON.parse(body || "{}") as Json;
    const { messages = [], stream, tools = [] } = request;
    const key = req.headers.authorization ?? "";
    asked.push({ key: `${key}. ${model}`, owners: ownersIn(JSON.stringify(request)) });
    const said = JSON.stringify(messages.findLast((m: Json) => m.role === "user")?.content ?? "");
    const content = `You said: ${said.match(/mk\.[a-z-]+\.said-\d+/g)?.at(-1)}`;
    // long enough that the users' turns overlap
    await new Promise((r) => setTimeout(r, 300));
    const head = { id: "x", created: 1, model: "stand-in" };
    // asked for a table of suppliers, it takes the line that names one
    const [line, name] = said.match(/supplier: (mk\.[\w.-]+)/) ?? [];
    const tables = tools.find((t: Json) => t.function?.name === "tables")?.function;
    const found = { supplier: { quote: line, value: name } };
    const answer = tables && {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          index: 0,
          id: "call-1",
          type: "function",
          function: {
            name: "tables",
            arguments: JSON.stringify(
              Object.fromEntries(
                Object.keys(tables.parameters.properties).map((table) => [table, found]),
              ),
            ),
          },
        },
      ],
    };
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    if (!stream) {
      const message = answer || { role: "assistant", content };
      const finish_reason = answer ? "tool_calls" : "stop";
      const choices = [{ index: 0, message, finish_reason }];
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
    send(answer || { role: "assistant", content }, null);
    send({}, answer ? "tool_calls" : "stop", { usage });
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { asked, endpoint: `http://127.0.0.1:${port}/v1`, close: () => server.close() };
}

/** A user in their runtime: their calls and connections, all they receive checked. */
class Session {
  readonly user: string;
  readonly name: string;
  readonly owner: string;
  readonly runtime: string;
  readonly application: Application;
  /** A folder on the server's disk, mounted by this application: an outside storage is its user's,
   * in all their applications. `disk` is its address, where the host reaches the disk. */
  readonly folder: string;
  readonly disk?: string;
  view?: Subscriber;
  replies = 0;
  frames = 0;
  marks = 0;
  readonly leaks: string[] = [];
  readonly #run: HostRun;
  #token = "";

  constructor({ user, name, application, owner }: Place, run: HostRun) {
    this.user = user;
    this.name = name;
    this.owner = owner;
    this.runtime = `${user}/${name}`;
    this.application = application;
    this.folder = `${root}data/users/${owner}`;
    if (run.host !== "workerd") this.disk = `resource://disk-${name}`;
    this.#run = run;
  }

  #received(from: string, text: string) {
    this.marks += text.match(/mk\\*\./g)?.length ?? 0;
    for (const owner of ownersIn(text))
      if (!this.sees(owner))
        this.leaks.push(`${this.owner} got ${owner}'s from ${from}: ${text.slice(0, 300)}`);
  }

  /** Whether what bears the marks of `owner` is for this session: its own, and its user's. */
  sees(owner: string) {
    return owner === this.owner || owner === this.user;
  }

  /** Whether its application has all these fragments. */
  has(...fragments: string[]) {
    return fragments.every((id) => this.application.fragments.includes(id));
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

  /** Their vault, which a page opens for the runtime. */
  async openVault() {
    const noFiles = async () => {
      throw new Error("no storages here");
    };
    const port = await this.#run.connect(this.runtime, "storage", this.#token);
    servePageFiles(
      port as never,
      noFiles,
      vaultAgent(async () => "pw"),
    );
  }

  /** The model the user's agents use in all their applications, with a key of the user's own. */
  async useModel(endpoint: string) {
    await this.run("system.agents/set-key", { key: mark(this.user, "key") });
    const settings = {
      provider: "openai",
      endpoint,
      model: "stand-in",
      "fast-model": mark(this.user, "model"),
    };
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
    assert.equal(
      status,
      200,
      `${this.owner}: ${id} ${JSON.stringify(args).slice(0, 200)}: ${text}`,
    );
    return JSON.parse(text).value;
  }

  mark(rest: string) {
    return mark(this.owner, rest);
  }

  /** Where it keeps files: its own storages, marked as its own, and its folder on the disk, marked
   * as its user's. */
  places(): { at: string; owner: string }[] {
    const own = [NOTES, OWN, "resource://box"].map((at) => ({ at, owner: this.owner }));
    return this.disk ? [...own, { at: this.disk, owner: this.user }] : own;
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

/** Files of the same names, in each storage, written and read until `done`: a session whose own
 * work is short is still at work beside the others'. */
async function files(s: Session, done: () => boolean) {
  for (let n = 0; n < 10 || !done(); n++) {
    // the first ten as fast as it goes; then at a person's pace
    if (n >= 10) await new Promise((r) => setTimeout(r, 1000));
    for (const { at, owner } of s.places()) {
      const text = `# Plan ${n}\n\n${mark(owner, `plan-${n}`)} at ${at}\n`;
      await s.write(`${at}/work/plan.md`, text);
      assert.equal(await s.read(`${at}/work/plan.md`), text);
    }
  }
}

/** A table filled from files by the user's model, asked in SQL, and a script's rows: with the rest done, as one process
 * that serves everybody is at its limit before. */
async function fillTable(s: Session) {
  await s.write(`${NOTES}/bills/one.md`, `# Bill\n\nsupplier: ${s.mark("supplier")}\n`);
  const definition = `${NOTES}/suppliers.extraction.json`;
  const fields = [{ name: "supplier", type: "text" }];
  const asked = { files: ["notes/bills"], tables: { bills: { fields } } };
  await s.write(definition, JSON.stringify(asked));
  await s.run("org.statewalker.extractions/run", { definition });
  const status = () => s.run("org.statewalker.extractions/status", { definition });
  await until("the table", status, (now) => !now.job && now.states.done === 1);
  const files = [`${NOTES}/suppliers/suppliers.database.json`];
  const sql = "select supplier, _file from bills";
  const { rows } = await s.run("org.statewalker.sql-tables/query", { files, sql });
  assert.deepEqual(rows, [[s.mark("supplier"), "notes/bills/one.md"]]);
  // a script gets such rows too
  const manifest = { natures: [SCRIPTS], scripts: { ai: true } };
  await s.write(`${NOTES}/rows/.project/manifest.json`, JSON.stringify(manifest));
  await s.write(`${NOTES}/rows/in/one.md`, `# Bill\n\nsupplier: ${s.mark("row")}\n`);
  const script = `export default (_, { ai }) => ai.extract("in", ${JSON.stringify(fields)});\n`;
  await s.write(`${NOTES}/rows/rows.ts`, script);
  await s.run("org.statewalker.scripts/set-grant", { project: "rows", ai: { tokens: 100_000 } });
  const ran = await s.run("org.statewalker.scripts/run", { project: "rows", file: "rows.ts" });
  assert.deepEqual(JSON.parse(ran.answer ?? "null"), {
    rows: [{ supplier: s.mark("row"), _file: "in/one.md" }],
    problems: [],
    leftOut: 0,
  });
}

/** What is done in every application that has the fragments it `needs`: the names are everybody's,
 * the marks the session's. */
const WORK: { what: string; needs: string[]; work: (s: Session) => Promise<unknown> }[] = [
  {
    what: "the clipboard",
    needs: [],
    async work(s) {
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
  },
  {
    what: "a Word document and its versions",
    needs: [DOC_VERSIONS],
    async work(s) {
      await s.run("org.statewalker.doc-versions/save", { uri: OFFER, name: s.mark("first") });
      const edits = [{ do: "replace", old: "30 April", new: s.mark("date") }];
      await s.run("system.files/edit-document", { uri: OFFER, edits });
      await s.run("org.statewalker.doc-versions/save", { uri: OFFER, name: s.mark("second") });
      const { markdown } = await s.run("system.files/read-document", { uri: OFFER });
      assert.ok(
        markdown.includes(s.mark("date").replaceAll(".", "\\.")) ||
          markdown.includes(s.mark("date")),
        markdown,
      );
      const { versions } = await s.run("org.statewalker.doc-versions/versions", { uri: OFFER });
      assert.equal(versions.length, 2);
    },
  },
  {
    what: "a project tested, built, committed and deployed",
    needs: [BUILD_TESTS, GIT, DEPLOY],
    async work(s) {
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
  },
  {
    what: "a script with a variable in its module",
    needs: [SCRIPTS],
    async work(s) {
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
  },
  {
    what: "a folder kept the same on another storage",
    needs: [FOLDER_SYNC],
    async work(s) {
      await s.write(`${NOTES}/cabin/diary.md`, `# Diary\n\n${s.mark("diary")}\n`);
      const pair = { a: `${NOTES}/cabin`, b: "resource://box/cabin", create: true };
      await s.run("org.statewalker.folder-sync/pair", pair);
      const copy = "resource://box/cabin/diary.md";
      const read = () => s.read(copy).catch(() => "");
      await until("the copy", read, (text) => text.includes(s.mark("diary")));
    },
  },
  {
    what: "words found in the files",
    needs: [SEARCH],
    async work(s) {
      await s.write(`${NOTES}/harbour/log.md`, `# Log\n\nThe harbour of ${s.mark("found")}\n`);
      const ask = async () => {
        const args = { query: "harbour", text: true };
        return (await s.call("run", ["org.statewalker.search/search", args])).text;
      };
      await until("the search", ask, (text) => ownersIn(text).includes(s.owner));
    },
  },
  {
    what: "notes and a setting",
    needs: [NOTES_ID],
    async work(s) {
      for (let n = 0; n < 5; n++)
        await s.run("org.statewalker.notes/add", { text: s.mark(`note-${n}`) });
      const folder = { key: "org.statewalker.notes/daily-folder", value: s.mark("daily") };
      await s.run("system.workbench/set-setting", folder);
    },
  },
  {
    what: "todos",
    needs: [TODOS],
    async work(s) {
      for (let n = 0; n < 5; n++)
        await s.run("org.statewalker.todos/add", { text: s.mark(`todo-${n}`) });
    },
  },
  {
    what: "a collection",
    needs: [COLLECTIONS],
    async work(s) {
      await s.write(`${NOTES}/shelf/book.md`, `# Book\n\n${s.mark("book")}\n`);
      const collection = { title: s.mark("collection"), files: [`${NOTES}/shelf`] };
      await s.run("org.statewalker.collections/make", collection);
    },
  },
  {
    what: "a process that waits for its owner",
    needs: [FSM_PROCESS],
    async work(s) {
      const params = { employee: s.mark("employee") };
      await s.run("org.statewalker.fsm-process/start", { process: "LeaveRequest", params });
    },
  },
  {
    what: "a chat with an agent, on a key of one's own",
    needs: [CHAT],
    async work(s) {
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
  },
  {
    what: "what the code studio's other fragments keep",
    needs: [WIKI, FILE_SYNC],
    async work(s) {
      await s.run("org.statewalker.peershare/set-name", { name: s.mark("sharer") });
      await s.run("org.statewalker.typescript/symbols", { uri: `${NOTES}/web/src/greet.ts` });
      for (const id of ["system.peers/list", "system.fragments/repositories"]) await s.run(id);
      for (const id of ["wiki/snapshots", "file-sync/list", "mcp-servers/list"])
        await s.run(`org.statewalker.${id}`);
    },
  },
  {
    what: "what the kitchen sink's other fragments keep",
    needs: [NOTES_EXPORT, REPORTS],
    async work(s) {
      await s.run("org.statewalker.notes-export/export");
      await s.run("org.statewalker.reports/list");
    },
  },
  {
    what: "views",
    needs: [],
    async work(s) {
      if (s.has(NOTES_ID)) await s.run("org.statewalker.notes/show");
      if (s.has(TODOS)) await s.run("org.statewalker.todos/show");
      await s.run("system.help/find", { query: "versions" });
      await s.run("system.explorer/show-explorer");
      await s.run("system.files/open", { uri: `${NOTES}/welcome.md` });
    },
  },
];

/** All that is there of a session's work, as they are told it: compared after each later step. */
async function everything(s: Session) {
  const run = (id: string, args?: object) => s.run(`org.statewalker.${id}`, args);
  const parts: [string, string, () => Promise<Json>][] = [
    [TODOS, "todos", async () => (await run("todos/list")).items],
    [
      NOTES_ID,
      "notes",
      async () => (await run("notes/list")).notes.map((n: Json) => n.text).sort(),
    ],
    [NOTES_ID, "folder", () => s.setting("org.statewalker.notes/daily-folder")],
    [CHAT, "chats", () => run("chat/list")],
    [CHAT, "model", () => s.setting("system.agents/fast-model")],
    [
      COLLECTIONS,
      "collections",
      async () => (await run("collections/list")).collections.map((c: Json) => c.title),
    ],
    [
      FSM_PROCESS,
      "runs",
      async () => (await run("fsm-process/runs")).map((r: Json) => [r.process, r.status]),
    ],
    [
      DEPLOY,
      "deployments",
      async () => (await run("deploy/list")).deployments.map((d: Json) => `${d.name} ${d.release}`),
    ],
    [
      SCRIPTS,
      "said",
      async () => {
        const sql = "select text from said order by id";
        const { rows } = await run("scripts/query-data", { project: "tools", sql });
        return rows.flat().map((r: Json) => r.text ?? r);
      },
    ],
    [
      GIT,
      "commits",
      async () =>
        (await run("git/log", { project: `${NOTES}/web` })).commits.map((c: Json) =>
          c.message.trim(),
        ),
    ],
    [
      DOC_VERSIONS,
      "versions",
      async () =>
        (await run("doc-versions/versions", { uri: OFFER })).versions.map((v: Json) => v.name),
    ],
    [FOLDER_SYNC, "copy", () => s.read("resource://box/cabin/diary.md")],
  ];
  const has: Record<string, Json> = {
    files: await Promise.all(s.places().map(({ at }) => s.read(`${at}/work/plan.md`))),
    projects: (await s.run("system.files/projects")).projects.map((p: Json) => p.uri),
  };
  for (const [fragment, name, ask] of parts) if (s.has(fragment)) has[name] = await ask();
  return has;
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
      // the server still runs: a write of its own is waited for
      const how = { readOnly: true, readBigInts: true, timeout: 5000 };
      const db = new DatabaseSync(`${data}/${file}`, how);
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

/** `places` at work at once; `data`: the folder where the host keeps its Durable Objects. */
export async function usersScenario(run: HostRun, data: string, places: Place[]) {
  const sessions = places.map((place) => new Session(place, run));
  const users = [...new Set(places.map((p) => p.user))];
  const all = <T>(work: (s: Session) => Promise<T>) => Promise.all(sessions.map(work));
  const model = await standInModel();
  const noLeaks = (when: string) => {
    const leaks = sessions.flatMap((s) => s.leaks);
    assert.equal(
      leaks.length,
      0,
      `${when}: ${leaks.length} leaks:\n${leaks.slice(0, 10).join("\n")}`,
    );
  };

  console.log(
    `\n1. ${users.length} users open ${places.length} applications, and mount their files under the same names`,
  );
  for (const s of sessions) console.log(`   ${s.runtime}: ${s.application.title}`);
  for (const user of users) {
    const { header } = await createVault("pw");
    await run.api("profile", user, "vaultCreate", header);
  }
  await all(async (s) => {
    rmSync(s.folder, { recursive: true, force: true });
    mkdirSync(s.folder, { recursive: true });
    writeFileSync(`${s.folder}/mine.md`, `# Mine\n\n${mark(s.user, `from-${s.name}`)}\n`);
    await s.signIn();
    const app = { id: s.runtime, owner: s.user, application: s.application.id };
    const made = await s.call("create", [app]);
    assert.equal(made.status, 200, made.text);
    await s.connect();
    await s.openVault();
    for (const name of ["own", "box"])
      await s.run("system.files/mount", { name, backend: "sqlite", root: name });
    await s.write(`${OWN}/mine.md`, `# Mine\n\n${s.mark("mine")}\n`);
    // all at once, each a folder of the server's disk, which joins those of its user
    if (s.disk) {
      const name = `disk-${s.name}`;
      await s.run("system.files/mount", { name, backend: "node", root: s.folder });
    }
    for (const path of samples) {
      const base64 = readFileSync(`${root}web/assets/samples/${path}`).toString("base64");
      await s.run("system.files/write", { uri: `${NOTES}/${path}`, base64 });
    }
    // and in every folder a file whose name is theirs, for what is kept of files by name alone
    for (const folder of ["cabin", "data", "documents", "lab", "tools", "web", "web/src"])
      await s.write(`${NOTES}/${folder}/${s.mark("named")}.md`, `# ${s.mark("named")}\n`);
  });
  // each folder of the disk is the user's: a page that opens any of their applications finds it
  await all(async (s) => {
    await s.connect();
    for (const of of sessions.filter((o) => o.user === s.user && o.disk)) {
      const has = await until(
        `${of.disk} in ${s.runtime}`,
        () => s.read(`${of.disk}/mine.md`).catch((e) => e.message),
        (text) => text.startsWith("# Mine"),
      );
      assert.ok(has.includes(mark(s.user, `from-${of.name}`)), has);
    }
  });
  // the model is the user's: set in one of their applications, it is there in the others
  const withChat = sessions.filter((s) => s.has(CHAT));
  await Promise.all(
    users.map((user) => withChat.find((s) => s.user === user)?.useModel(model.endpoint)),
  );
  noLeaks("the mounts");

  console.log("2. They do the same work at the same time");
  const started = performance.now();
  let left = sessions.length;
  await all(async (s) => {
    const work = WORK.filter(({ needs }) => s.has(...needs)).map(async ({ what, work }) =>
      within(work(s), 150_000).catch((e) => {
        throw new Error(`${s.owner}, ${what}: ${e.message}`, { cause: e });
      }),
    );
    const own = Promise.all(work).finally(() => left--);
    await Promise.all([own, files(s, () => left === 0)]);
  });
  console.log("   files of the same names, in each storage: all, until the last is done");
  for (const { what, needs } of WORK)
    console.log(`   ${what}: ${sessions.filter((s) => s.has(...needs)).length}`);
  console.log(`   ${Math.round(performance.now() - started)} ms, all of them at work`);
  const withTables = sessions.filter((s) => s.has(EXTRACTIONS, SQL, SCRIPTS));
  await Promise.all(withTables.map(fillTable));
  console.log(`   then a table filled from files by the model: ${withTables.length}`);
  noLeaks("the work");
  model.close();
  assert.ok(model.asked.length >= 3 * withChat.length, "the agents asked the model");
  for (const { key, owners } of model.asked) {
    // one application's words, on its own user's key, by a model of theirs
    assert.equal(owners.length, 1, `a request with ${key} holds the words of ${owners}`);
    const asking = sessions.find((s) => s.owner === owners[0]);
    assert.deepEqual(ownersIn(`${key}.`), [asking?.user], `${owners}'s request with ${key}`);
  }

  console.log("3. Each has all of their own, and nothing else");
  const had = await all(everything);
  for (const [n, s] of sessions.entries()) {
    const has = had[n] as Awaited<ReturnType<typeof everything>>;
    const of = (what: string, many: number) =>
      Array.from({ length: many }, (_, i) => s.mark(`${what}-${i}`));
    const expected: [string, string, unknown][] = [
      [TODOS, "todos", of("todo", 5)],
      [NOTES_ID, "notes", of("note", 5)],
      [COLLECTIONS, "collections", [s.mark("collection")]],
      [DEPLOY, "deployments", ["web 1"]],
      [SCRIPTS, "said", of("run", 4)],
      [GIT, "commits", [s.mark("commit")]],
      [DOC_VERSIONS, "versions", [s.mark("second"), s.mark("first")]],
    ];
    for (const [fragment, name, value] of expected)
      if (s.has(fragment)) assert.deepEqual(has[name], value, `${s.owner}'s ${name}`);
    if (s.has(FSM_PROCESS)) assert.equal(has.runs.length, 1);
    if (s.has(NOTES_ID)) assert.deepEqual(ownersIn(JSON.stringify(has.folder)), [s.owner]);
    // the user's, in each of their applications
    if (s.has(CHAT)) assert.deepEqual(ownersIn(JSON.stringify(has.model)), [s.user]);
    if (s.disk)
      assert.deepEqual(ownersIn(readFileSync(`${s.folder}/work/plan.md`, "utf8")), [s.user]);
    if (s.has(NOTES_ID))
      await (s.view as Subscriber).until(
        () =>
          s.view
            ?.surfaces()
            .some((id) => JSON.stringify(s.view?.model(id)).includes(s.mark("note-4"))),
        30_000,
      );
  }
  noLeaks("the results");

  console.log("4. No user gets into another's application");
  for (const s of sessions)
    for (const other of sessions.filter((o) => o.user !== s.user)) {
      const read = ["system.files/read", { uri: `${OWN}/mine.md` }];
      const write = ["system.files/write", { uri: `${OWN}/mine.md`, text: s.mark("intruder") }];
      for (const args of [read, write])
        assert.equal((await s.call("run", args, other.runtime)).status, 403);
      const content = `content?uri=${encodeURIComponent(`${OWN}/mine.md`)}`;
      assert.equal((await s.request(content, {}, other.runtime)).status, 403);
      const token = await run.edge?.login(s.user);
      await assert.rejects(run.connect(other.runtime, "runtime", token));
      await assert.rejects(run.connect(other.runtime, "events", token));
    }
  noLeaks("the refusals");

  {
    console.log("5. On the server's disk, each fragment has a Durable Object per application");
    const objects = objectsOn(data);
    const named = objects.filter((o) => o.runtime);
    for (const o of objects) {
      // what one session may see: its own marks, and its user's
      const whose = sessions.filter((s) => o.owners.every((owner) => s.sees(owner)));
      assert.ok(whose.length, `a database with the marks of several: ${JSON.stringify(o)}`);
      if (!o.runtime) continue;
      const s = whose.find((s) => s.runtime === o.runtime);
      assert.ok(s, `a database with another's marks: ${JSON.stringify(o)}`);
      assert.ok(s.has(o.fragment as string), `not of its application: ${JSON.stringify(o)}`);
    }
    const main = named.filter((o) => o.key === undefined);
    const fragments = [...new Set(main.map((o) => o.fragment as string))].sort();
    // one and only one for each runtime, and the same in each runtime of one application
    for (const id of fragments) {
      const runtimes = main.filter((o) => o.fragment === id).map((o) => o.runtime);
      assert.equal(new Set(runtimes).size, runtimes.length, `two objects of ${id}`);
      const titles = new Set(
        sessions.filter((s) => runtimes.includes(s.runtime)).map((s) => s.application),
      );
      assert.deepEqual(
        runtimes.sort(),
        sessions
          .filter((s) => titles.has(s.application))
          .map((s) => s.runtime)
          .sort(),
        `the objects of ${id}`,
      );
    }
    assert.equal(new Set(objects.map((o) => o.file)).size, objects.length);
    const marked = objects.filter((o) => o.owners.length).length;
    for (const s of sessions)
      console.log(
        `   ${s.runtime}: ${main.filter((o) => o.runtime === s.runtime).length} fragments with an object of their own`,
      );
    console.log(
      `   ${fragments.length} fragments, ${main.length} objects, ${named.length - main.length} more by key (runs, projects)`,
    );
    console.log(
      `   ${objects.length} databases in all; ${marked} hold marks, each of one application or one user only`,
    );
    console.log(`   ${fragments.map((f) => f.replace("org.statewalker.", "")).join(", ")}`);
  }

  // one of alice's applications: her others keep theirs, as the other users do
  const one = sessions.find((s) => s.has(TODOS, DEPLOY)) as Session;
  console.log(`6. What is deleted in ${one.runtime}, the others keep`);
  const keep = () =>
    Promise.all(
      sessions.map(async (s, n) => {
        if (s !== one) assert.deepEqual(await everything(s), had[n], `${s.owner}'s`);
      }),
    );
  await Promise.all([
    (async () => {
      for (const { at } of one.places())
        await one.run("system.files/delete", { uris: [`${at}/work`], confirm: false });
      await one.run("org.statewalker.todos/clear", { confirm: false });
      await one.run("org.statewalker.deploy/remove", { deployment: "web", confirm: false });
      await one.run("system.files/unmount", { name: "box", confirm: false });
    })(),
    keep(),
  ]);
  await keep();
  assert.deepEqual((await one.run("org.statewalker.todos/list")).items, []);
  noLeaks("the deletions");

  console.log("7. After a restart, each is where they were");
  await run.restart();
  await all((s) => s.connect());
  await keep();
  noLeaks("the restart");

  const sum = (of: (s: Session) => number) => sessions.reduce((n, s) => n + of(s), 0);
  for (const s of sessions) assert.ok(s.marks > 100, `${s.owner} received nothing to check`);
  console.log(
    `\n${sum((s) => s.replies)} replies and ${sum((s) => s.frames)} frames, with ${sum((s) => s.marks)} marks: none of another user or application`,
  );
}
