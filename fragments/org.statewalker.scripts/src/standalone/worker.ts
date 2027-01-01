// The Worker of an exported application (statewalker/statewalker-root#1167): a project's pages and
// scripts with no platform. The static files answer first, as in the preview, then the scripts that
// make data files, then the project's page script. They run in one Durable Object, which keeps their
// data, their schedules and nothing else. `scripts/build-standalone.mjs` bundles this file into one
// module; `context.js`, `scripts.js` and `app.js` stand beside it in the exported folder.

import { DurableObject, type ObjectState } from "cloudflare:workers";
import { newDoSqliteDb } from "@statewalker/db-sqlite-do";
import type { FilesApi } from "@statewalker/webrun-files";
import { SqliteFilesApi } from "@statewalker/webrun-files-sqlite";
import { batch, blobs, type DataExport, deleteBlob, getBlob, imported, putBlob } from "../data.js";
import { namesOf } from "../grant.js";
import type { Answered, DataAsk, PlatformAsk, RunCalls } from "../harness.js";
import { MAX_BODY, MAX_LISTED } from "../limits.js";
import { type Made, madeBy, madeKey, typeOf, usedFirst } from "../loaders.js";
import { nextRun } from "../schedules.js";
import { askSource, notOf } from "../sources.js";
import told from "./app.js";
import { contextOf, madeOf, responseOf } from "./context.js";
import { type App, ASSETS, DATA, FILES, OBJECT, PRIVATE, sourceKey, TABLES } from "./exported.js";
import { scripts } from "./scripts.js";

const app = told as App;

interface Fetcher {
  fetch(request: Request): Promise<Response>;
}
type Env = Record<string, unknown> & {
  [ASSETS]: Fetcher;
  [OBJECT]: { idFromName(name: string): unknown; get(id: unknown): Fetcher };
};

const text = (status: number, said: string) =>
  new Response(said, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
const reads = ({ method }: Request) => method === "GET" || method === "HEAD";
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** The names of a request's path; undefined for one that names no file. */
function pathOf(request: Request): { names: string[]; folder: boolean } | undefined {
  try {
    const path = decodeURIComponent(new URL(request.url).pathname);
    const names = path.split("/").filter(Boolean);
    if (names.some((n) => n === "." || n === ".." || n.includes("\\"))) return undefined;
    return { names, folder: !names.length || path.endsWith("/") };
  } catch {
    return undefined;
  }
}

/** A static file, by its path. */
function asset(env: Env, path: string, request?: Request): Promise<Response> {
  const at = path.split("/").map(encodeURIComponent).join("/");
  const url = new URL(`/${at}`, request?.url ?? "http://assets");
  return env[ASSETS].fetch(
    new Request(url, request && { method: request.method, headers: request.headers }),
  );
}

/** The one object there is. */
const ONLY = "app";
const theApp = (env: Env) => env[OBJECT].get(env[OBJECT].idFromName(ONLY));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const its = pathOf(request);
    if (!its || its.names[0] === PRIVATE) return text(404, "Not found");
    if (reads(request)) {
      const path = its.names.join("/");
      const tries = its.folder
        ? [path ? `${path}/index.html` : "index.html"]
        : /\.[a-z0-9]+$/i.test(path)
          ? [path]
          : [path, `${path}.html`, `${path}/index.html`];
      for (const at of tries) {
        const answer = await asset(env, at, request);
        if (answer.status !== 404) return answer;
      }
    }
    return theApp(env).fetch(request);
  },

  /** A Durable Object starts when it is first asked something: this sets the schedules going. */
  async scheduled(_: unknown, env: Env): Promise<void> {
    await theApp(env).fetch(new Request(`http://app/${PRIVATE}/wake`));
  },
};

/** Where a schedule stands. */
interface Kept {
  every: string;
  timeZone?: string;
  next?: number;
  last?: number;
}

const ASKED = { batch, blobs, getBlob, deleteBlob, putBlob } as unknown as Record<
  string,
  (ctx: DataContext, ...args: unknown[]) => unknown
>;
type DataContext = Parameters<typeof getBlob>[0];

/** After a run that failed, how long a page is answered without another try (ms). */
const RETRY = 30_000;

class Application extends DurableObject<Env> {
  #files?: Promise<FilesApi>;
  #ready?: Promise<void>;
  /** The runs of the scripts that make data files. */
  #making = new Map<string, Promise<void>>();
  /** The scheduled runs that go on. */
  #going = new Set<string>();

  constructor(ctx: ObjectState, env: Env) {
    super(ctx, env);
    this.#start().catch((e) => console.error("The application did not start:", e));
  }

  get #data(): DataContext {
    const { storage } = this.ctx;
    const files = (spec: { root?: string }) => {
      this.#files ??= (async () => {
        const its = new SqliteFilesApi(newDoSqliteDb(storage), { tablePrefix: `fs_${spec.root}_` });
        await its.init();
        return its;
      })();
      return this.#files;
    };
    return { storage, files } as unknown as DataContext;
  }

  /** Takes in the data that came along, once, and sets the schedules going; tried again by the next
   * request when it fails. */
  #start(): Promise<void> {
    this.#ready ??= (async () => {
      const { storage } = this.ctx;
      const had = await storage.get<string>("data");
      if (app.data && had !== "all") {
        const { blobs: kept, made } = app.data;
        if (had !== "tables") {
          const tables: DataExport = await this.#read(TABLES).then((r) => r.json());
          await imported(this.#data, tables, fromBase64);
          await storage.put("data", "tables");
        }
        for (const { key, file } of kept)
          await putBlob(
            this.#data,
            key,
            new Uint8Array(await (await this.#read(`${DATA}/${file}`)).arrayBuffer()),
          );
        await storage.put("made", made);
      }
      await storage.put("data", "all");
      await this.#plan();
    })().catch((e) => {
      this.#ready = undefined;
      throw e;
    });
    return this.#ready;
  }

  async #read(path: string): Promise<Response> {
    const answer = await asset(this.env, path);
    if (!answer.ok) throw new Error(`"${path}" is not among the static files`);
    return answer;
  }

  // ---- the requests ------------------------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    await this.#start();
    const { names = [] } = pathOf(request) ?? {};
    if (names[0] === PRIVATE) return new Response(null, { status: 204 });
    const file = names.join("/");
    const maker = reads(request) && app.scripts.find((s) => madeBy(s) === file);
    if (maker) return this.#load(maker, file, request);
    if (!app.page) return text(404, "Not found");
    const body = reads(request) ? undefined : new Uint8Array(await request.arrayBuffer());
    if ((body?.length ?? 0) > MAX_BODY) return text(413, "The request is too long");
    const { url, method, headers } = request;
    const asked = new Request(url, { method, headers, ...(body?.length && { body }) });
    try {
      const { response } = await this.#run(app.page, async (script, given) =>
        responseOf(await script(asked, given), app.page as string),
      );
      const none = method === "HEAD" || [101, 204, 205, 304].includes(response.status);
      return new Response(none ? null : (response.body as BodyInit), response);
    } catch {
      return text(500, "The page failed: why is in the log of its Worker");
    }
  }

  /** The data file that `script` makes: as it was made last by this code, else made now; when that
   * fails, the data before it. */
  async #load(script: string, file: string, { method }: Request): Promise<Response> {
    let its = await this.#madeBy(script);
    const code = app.codes[script];
    const failed = its?.failed?.code === code && Date.now() - (its?.failed?.at ?? 0) < RETRY;
    if ((its?.at === undefined || its.code !== code) && !failed) {
      await this.#make(script);
      its = await this.#madeBy(script);
    }
    const bytes = its?.at === undefined ? null : await getBlob(this.#data, madeKey(file));
    if (!bytes) return text(500, `${file} was not made: why is in the log of the Worker`);
    const headers = {
      "content-type": typeOf(file),
      "last-modified": new Date(its?.at ?? 0).toUTCString(),
      "x-data": its?.failed || its?.code !== code ? "failed" : "ok",
    };
    return new Response(method === "HEAD" ? null : (bytes as BodyInit), { headers });
  }

  async #madeBy(script: string): Promise<Made | undefined> {
    return (await this.ctx.storage.get<Record<string, Made>>("made"))?.[script];
  }

  /** Runs a script that makes a data file; whoever asks meanwhile waits for the same run. */
  #make(script: string): Promise<void> {
    const now = this.#making.get(script) ?? this.#makes(script);
    this.#making.set(script, now);
    return now.finally(() => {
      if (this.#making.get(script) === now) this.#making.delete(script);
    });
  }

  async #makes(script: string): Promise<void> {
    const { storage } = this.ctx;
    const makes = madeBy(script) as string;
    const first = app.scripts.find((s) => madeBy(s) === makes);
    if (first && first !== script) return console.error(`${script}: ${usedFirst(first, makes)}`);
    const at = Date.now();
    const code = app.codes[script] ?? "";
    const had = await this.#madeBy(script);
    let now: Made;
    try {
      const { made } = await this.#run(script, async (run, given) =>
        madeOf(await run({ lastRunAt: had?.at ?? null }, given), script),
      );
      await putBlob(this.#data, madeKey(makes), made);
      now = { at, bytes: made.length, code };
    } catch (e) {
      now = { ...had, failed: { at, code, message: messageOf(e) } };
    }
    await storage.put("made", { ...(await storage.get<object>("made")), [script]: now });
  }

  // ---- the schedules -----------------------------------------------------------------------------

  /** Keeps where each schedule stands, and sets the alarm to the first that is due. */
  async #plan(went: Record<string, number> = {}): Promise<Record<string, Kept>> {
    const { storage } = this.ctx;
    const had = (await storage.get<Record<string, Kept>>("schedules")) ?? {};
    const least = app.limits.minutes * 60_000;
    const kept: Record<string, Kept> = {};
    for (const { file, every, timeZone } of app.schedules) {
      const same = had[file]?.every === every && had[file]?.timeZone === timeZone;
      const its: Kept = { ...(same && had[file]), every, ...(timeZone && { timeZone }) };
      if (went[file]) its.last = went[file];
      if (its.next === undefined || went[file]) {
        const now = Date.now();
        const from = least > 60_000 && its.last ? Math.max(now, its.last + least - 1) : now;
        try {
          its.next = nextRun(its, from, its.next);
        } catch (e) {
          console.error(`${file}: ${messageOf(e)}`);
        }
      }
      kept[file] = its;
    }
    await storage.put("schedules", kept);
    const next = Object.values(kept).flatMap((s) => (s.next ? [s.next] : []));
    if (next.length) await storage.setAlarm(Math.min(...next));
    else await storage.deleteAlarm();
    return kept;
  }

  /** Runs what is due. The next times are kept first, so ending the host in the middle loses none. */
  async alarm(): Promise<void> {
    await this.#start();
    const now = Date.now();
    const had = (await this.ctx.storage.get<Record<string, Kept>>("schedules")) ?? {};
    const due = Object.keys(had).filter((file) => (had[file]?.next ?? Infinity) <= now);
    await this.#plan(Object.fromEntries(due.map((file) => [file, now])));
    await Promise.all(
      due.map(async (file) => {
        if (this.#going.has(file))
          return console.warn(
            `${file}: its schedule came again while it was still running: skipped`,
          );
        this.#going.add(file);
        try {
          if (madeBy(file)) await this.#make(file);
          else
            await this.#run(file, (script, given) =>
              script({ lastRunAt: had[file]?.last ?? null }, given),
            );
        } catch {
          // told in the log
        } finally {
          this.#going.delete(file);
        }
      }),
    );
  }

  // ---- a run -------------------------------------------------------------------------------------

  /** Calls the script `file` by `calling`; what it throws is told in the Worker's log. */
  async #run<T>(
    file: string,
    calling: (
      script: (input: unknown, context: unknown) => unknown,
      given: unknown,
    ) => Promise<T> | T,
  ): Promise<T> {
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { default: script } = (await scripts[file]?.()) ?? {};
      if (typeof script !== "function")
        throw new Error(`The default export of ${file} is not a function`);
      const live =
        <A>(call: (ask: A) => Promise<unknown>) =>
        async (ask: A): Promise<Answered> => {
          try {
            if (over) throw new Error("This run is over");
            return { value: await call(ask) };
          } catch (e) {
            return { refused: messageOf(e) };
          }
        };
      const calls: Omit<RunCalls, "log"> = {
        data: live(async ([name, ...args]: DataAsk) => ASKED[name]?.(this.#data, ...args)),
        platform: live((ask: PlatformAsk) => this.#act(ask)),
      };
      const { seconds } = app.limits;
      const late = new Promise<never>((_, reject) => {
        const why = new Error(`It took more than ${seconds} s, the most a run may take`);
        timer = setTimeout(() => reject(why), seconds * 1000);
      });
      const its = calling(
        script as (input: unknown, context: unknown) => unknown,
        contextOf(calls, this.#given(file)),
      );
      return await Promise.race([its, late]);
    } catch (e) {
      console.error(`${file} failed:`, e instanceof Error ? (e.stack ?? e.message) : e);
      throw e;
    } finally {
      over = true;
      clearTimeout(timer);
    }
  }

  /** A variable or a secret of the Worker; CellB has a secret in its process's environment. */
  #setting(name: string): string | undefined {
    const { process } = globalThis as { process?: { env?: Record<string, string | undefined> } };
    const its = this.env[name] ?? process?.env?.[name];
    return typeof its === "string" ? its : undefined;
  }

  /** The variables a script gets, of the Worker's own: a secret only where its files write its name. */
  #given(file: string) {
    const its = [...app.variables, ...app.secrets.filter((s) => app.words[file]?.includes(s))];
    const missing = its.filter((name) => this.#setting(name) === undefined);
    if (missing.length)
      throw new Error(`Set the Worker's variables or secrets ${missing.join(", ")}`);
    return {
      values: Object.fromEntries(its.map((name) => [name, this.#setting(name) as string])),
      withheld: app.secrets.filter((s) => !its.includes(s)),
    };
  }

  /** What a script asks of the platform, which is not here: it has the project's files and its data
   * sources. */
  async #act(ask: PlatformAsk): Promise<unknown> {
    if (ask[0] === "ai")
      throw new Error("The owner's model is the platform's: this application runs without it");
    const [what, target] = ask;
    if (what === "run")
      throw new Error(
        `The command "${target}" is the platform's: this application runs without it`,
      );
    if (what === "source") {
      const to = Object.hasOwn(app.sources, target) ? app.sources[target] : undefined;
      if (!to) throw new Error(`The source "${target}" is not connected`);
      if (to.kind === "folder")
        throw new Error(
          ask[2][0] === "sql" || ask[2][0] === "fetch"
            ? notOf(target, "folder", ask[2][0]).message
            : `The source "${target}" is a folder of the platform: this application runs without it`,
        );
      const key = to.key ? this.#setting(sourceKey(target)) : undefined;
      if (to.key && key === undefined)
        throw new Error(`The source "${target}": set the Worker's secret ${sourceKey(target)}`);
      return askSource(target, to, key, ask[2]);
    }
    const names = namesOf(target);
    if (what === "write" || what === "delete")
      throw new Error(`"${target}" can't be written: the files of a release are only read`);
    if (what === "read") {
      const path = names.join("/");
      if (!app.files.some((f) => f.path === path)) return undefined;
      const page = path.startsWith(`${app.output}/`) && path.slice(app.output.length + 1);
      return new Uint8Array(await (await this.#read(page || `${FILES}/${path}`)).arrayBuffer());
    }
    return listed(names);
  }
}

/** The entries of a folder of the project. */
function listed(names: string[]) {
  const under = names.length ? `${names.join("/")}/` : "";
  const found = new Map<string, { name: string; path: string; folder: boolean; size?: number }>();
  for (const { path, size } of app.files) {
    if (!path.startsWith(under)) continue;
    const [name = "", ...deeper] = path.slice(under.length).split("/");
    const folder = deeper.length > 0;
    found.set(name, { name, path: `${under}${name}`, folder, ...(!folder && { size }) });
  }
  const all = [...found.values()].sort((a, b) => (a.path < b.path ? -1 : 1));
  return all.slice(0, MAX_LISTED);
}

const fromBase64 = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export { Application as App };
