// The Workers' server part (statewalker/statewalker-platform#381). Its main instance takes the
// requests of the previews; each project has an instance of its own, which loads the project's Worker
// and runs each of its Durable Objects in a facet of itself: a SQLite storage of its own, that stays
// when the code changes. The instance keeps the code it runs, so that an alarm wakes it with no page
// open, and the log.

import {
  changed,
  defineServer,
  type ForwardedRequest,
  type ForwardedResponse,
  instancesOf,
  pathIn,
  type ServerContext,
  type ServerOf,
  type WorkerCode,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { readText, writeBytes } from "@statewalker/fragment.build/builder";
import { pageAnswer, pageRequest } from "@statewalker/fragment.preview/pages";
import { modulesAgain } from "@statewalker/fragment.scripts/again";
import { scriptsHost } from "@statewalker/fragment.scripts/host";
import { follow, keyAt, know, leave, places } from "@statewalker/fragment.scripts/keys";
import { countSteps, stepsModule } from "@statewalker/fragment.scripts/steps";
import { type Again, rebundledBy, traced } from "@statewalker/fragment.scripts/trace";
import type { FileMove } from "@statewalker/system.files/api";
import {
  ID,
  KEPT_LINES,
  type LogLine,
  MAX_BODY,
  MAX_LINE,
  MAX_TIME,
  MAX_VISITS,
  type ObjectInfo,
  type Variable,
  type WorkerApi,
  WorkerChanged,
} from "./api.js";
import { ANSWERING, ASSET, CODE, RINGING, SECRETS } from "./asks.js";
import {
  type Answered,
  APP,
  type Asked,
  CHECK,
  checkModule,
  classOf,
  consoleModule,
  type HostCalls,
  type LoadedObject,
  type LoadedWorker,
  located,
  MAIN,
  type ObjectEvent,
  type ObjectProps,
  STEPS,
  shim,
  type Thrown,
  type Told,
} from "./shim.js";
import type { WorkerConfig } from "./wrangler.js";

/** A version of a project's Worker, as the runtime read it from the project. */
export interface WorkerVersion {
  version: string;
  code: string;
  /** Its source map; "" for none. */
  map: string;
  /** Its variables hold the secrets of `.dev.vars` too. */
  config: WorkerConfig;
}

const state = {
  /** The project's folder. */
  project: s.string({ default: "" }),
  /** The version kept here. */
  version: s.string({ default: "" }),
  config: s.json<WorkerConfig | null>({}, { default: null }),
  /** Those set here, which come before the settings' own; a secret has no value. */
  variables: s.json<Variable[]>({ type: "array" }, { default: [] }),
  /** Another one with each change of them, as the host may keep a Worker by its name: that of an
   * instance erased since, too. */
  revision: s.string({ default: "" }),
  /** The lines of the log up to this one were cleared, and when: they are kept for a day. */
  cleared: s.integer({ default: 0 }),
  clearedAt: s.number({ default: 0 }),
  /** No alarm comes: the project was gone when one was due. */
  paused: s.boolean({ default: false }),
  // the main instance's: where the projects' instances are
  ...places,
};
type Ctx = ServerContext<typeof state>;

const FILES = { backend: "sqlite", root: "worker" } as const;
/** The steps of an event where the host can't end the Worker (scripts' `steps`). */
const MAX_STEPS = 1_000_000_000;
/** An alarm that fails is tried again so often, first after so long, then twice as long each time. */
const TRIES = 6;
const RETRY = 2000;
/** The alarms wait so long for the vault, then ask again (ms). */
const LOCKED = 5 * 60_000;
/** How long a cleared log can come back (ms). */
const DAY = 24 * 60 * 60_000;
/** How often the open views hear of the log, at most (ms). */
const ANNOUNCE = 300;

// ---- what an instance has while it is awake --------------------------------------------------------

interface Awake {
  /** The version each facet that was started runs, by its name. */
  facets: Map<string, string>;
  taking?: { version: string; done: Promise<void> };
  /** The values of the secrets, once the vault gave them: they are stored nowhere here. */
  secrets?: Record<string, string>;
  /** The bundle that the host made of the code, of a version: it tells the places of its stacks. */
  again?: { version: string; its: Promise<Again | undefined> };
  announced: number;
  announcing?: ReturnType<typeof setTimeout>;
}
/** By their state, which is another one for each time the instance wakes, or was erased. */
const awake = new WeakMap<object, Awake>();

function awakeOf(ctx: Ctx): Awake {
  let its = awake.get(ctx.state);
  if (!its) {
    its = { facets: new Map(), announced: 0 };
    awake.set(ctx.state, its);
    const { sql } = ctx.storage;
    sql.exec(
      "create table if not exists log (n integer primary key autoincrement, at integer not null, level text not null, text text not null, version text not null, object text, path text, line integer, stack text)",
    );
    sql.exec(
      "create table if not exists objects (facet text primary key, class text not null, id text not null, name text, alarm integer, tries integer not null default 0)",
    );
  }
  return its;
}
function sql(ctx: Ctx, query: string, ...values: unknown[]): Record<string, unknown>[] {
  awakeOf(ctx);
  return ctx.storage.sql.exec(query, ...values).toArray();
}

function announce(ctx: Ctx): void {
  const its = awakeOf(ctx);
  if (its.announcing) return;
  const event = changed(WorkerChanged, { project: ctx.state.get("project") });
  const tell = () => {
    its.announced = Date.now();
    its.announcing = undefined;
    ctx.emit(event);
  };
  const wait = its.announced + ANNOUNCE - Date.now();
  if (wait <= 0) tell();
  else its.announcing = setTimeout(tell, wait);
}

// ---- the log -------------------------------------------------------------------------------------

type Entry = Pick<LogLine, "at" | "level" | "text"> & Partial<LogLine>;

/** What was cleared goes for good. */
function dropCleared(ctx: Ctx): void {
  sql(ctx, "delete from log where n <= ?", ctx.state.get("cleared"));
  ctx.state.put("cleared", 0);
}

function note(ctx: Ctx, version: string, entries: Entry[]): void {
  if (!entries.length) return;
  for (const { at, level, text, object, path, line, stack } of entries)
    sql(
      ctx,
      "insert into log (at, level, text, version, object, path, line, stack) values (?, ?, ?, ?, ?, ?, ?, ?)",
      ...[at, level, text.slice(0, MAX_LINE), version],
      ...[object ?? null, path ?? null, line ?? null, stack ?? null],
    );
  sql(ctx, "delete from log where n <= (select max(n) from log) - ?", KEPT_LINES);
  if (ctx.state.get("cleared") && ctx.state.get("clearedAt") < Date.now() - DAY) dropCleared(ctx);
  announce(ctx);
}

/** The code of now as a host bundles it anew (CellB on a server's process), made once of a version. */
function againOf(ctx: Ctx): Promise<Again | undefined> {
  const its = awakeOf(ctx);
  const version = ctx.state.get("version");
  const config = ctx.state.get("config");
  if (!config) return Promise.resolve(undefined);
  if (its.again?.version !== version)
    its.again = {
      version,
      its: modulesOf(ctx, config, MAIN, !loaded(ctx).worker.dispose)
        .then((modules) => modulesAgain(modules, MAIN))
        .catch(() => undefined),
    };
  return its.again.its;
}

/** `thrown` by its places in the source. */
async function placed(ctx: Ctx, thrown: Thrown) {
  const map = (await readText(await ctx.files(FILES), `${APP}.map`)) || "{}";
  try {
    return traced(thrown, APP, map, rebundledBy(thrown, APP) ? await againOf(ctx) : undefined);
  } catch {
    return { message: thrown.message };
  }
}

/** Notes an error, and answers it in words, with its place. */
async function failure(ctx: Ctx, version: string, thrown: Thrown, object?: string) {
  const { message, path, line, stack } = await placed(ctx, thrown);
  note(ctx, version, [
    { at: Date.now(), level: "error", text: message, object, path, line, stack },
  ]);
  return `${message}${path ? `\n${path}${line ? `:${line}` : ""}` : ""}`;
}

const lineOf = (row: Record<string, unknown>): LogLine => ({
  n: Number(row.n),
  at: Number(row.at),
  level: row.level as LogLine["level"],
  text: row.text as string,
  ...(row.object != null && { object: row.object as string }),
  ...(row.path != null && { path: row.path as string }),
  ...(row.line != null && { line: Number(row.line) }),
  ...(row.stack != null && { stack: row.stack as string }),
});

// ---- the Worker ----------------------------------------------------------------------------------

/** Lets go of what came over RPC at once: held, it keeps the instance from sleeping. */
const letGo = (held: unknown) => (held as Partial<Disposable> | undefined)?.[Symbol.dispose]?.();
const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** The modules of the Worker, from `main` on. `counted`: it counts its steps, as the host can't end it. */
async function modulesOf(ctx: Ctx, config: WorkerConfig, main: string, counted: boolean) {
  const text = (await readText(await ctx.files(FILES), APP)) ?? "";
  return {
    [main]: main === CHECK ? checkModule(counted) : shim(config, counted),
    "console.js": consoleModule(MAX_LINE),
    [APP]: located(counted ? countSteps(text) : text),
    ...(counted && { [STEPS]: stepsModule(MAX_STEPS) }),
  };
}

/** The Worker as it is kept here, loaded by the host unless it is already. `main`: its module that
 * says why the bundle does not start, else the one that answers. */
function loaded(ctx: Ctx, main = MAIN) {
  const { loader, appRuntime, key } = ctx;
  const config = ctx.state.get("config");
  if (!loader || !config) throw new Error("There is no Worker to run");
  const version = ctx.state.get("version");
  const revision = ctx.state.get("revision");
  const { secrets } = awakeOf(ctx);
  const set = ctx.state.get("variables").flatMap(({ name, value }) => {
    const its = value ?? secrets?.[name];
    return its === undefined ? [] : [[name, its]];
  });
  const worker = loader.get(
    `${ID}/${appRuntime}:${key}@${version}.${revision}/${main}`,
    async (): Promise<WorkerCode> => ({
      compatibilityDate: config.compatibilityDate,
      compatibilityFlags: config.compatibilityFlags,
      mainModule: main,
      modules: await modulesOf(ctx, config, main, !worker.dispose),
      env: { ...config.vars, ...Object.fromEntries(set) },
    }),
  );
  return { worker, version };
}

/** Has the values of the secrets here, before the Worker is loaded. */
async function unlocked(ctx: Ctx): Promise<void> {
  const its = awakeOf(ctx);
  const names = ctx.state.get("variables").flatMap((v) => (v.secret ? [v.name] : []));
  if (its.secrets || !names.length) return;
  const asked = [ctx.appRuntime, ctx.state.get("project"), names];
  const told = (await ctx.ask(SECRETS, asked)) as Record<string, string> | null;
  if (!told) throw new Error("The secrets are locked: the owner has to unlock the vault");
  its.secrets = told;
  // the alarms that waited for them
  plan(ctx);
}

/** Runs `go`, for so long as an event may take. */
async function inTime<T>(ctx: Ctx, version: string, go: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // one that never yields goes on no longer, where the host can end it
      if (ctx.state.get("version") === version) stop(ctx, "It took too long");
      reject(new Error(`It took more than ${MAX_TIME / 1000} s`));
    }, MAX_TIME);
  });
  try {
    return await Promise.race([go(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Ends the Worker and its Durable Objects; what they stored stays. */
function stop(ctx: Ctx, why: string): void {
  const { facets } = awakeOf(ctx);
  for (const name of facets.keys()) ctx.facets?.abort(name, new Error(why));
  facets.clear();
  if (ctx.state.get("config")) loaded(ctx).worker.dispose?.();
}

/** Takes `version` of the project's Worker, unless it is here: what ran before it ends. */
function take(ctx: Ctx, version: string): Promise<void> {
  const its = awakeOf(ctx);
  if (ctx.state.get("version") === version && !its.taking) return Promise.resolve();
  if (its.taking?.version === version) return its.taking.done;
  const done = (its.taking?.done ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const now = (await ctx.ask(CODE, [
        ctx.appRuntime,
        ctx.state.get("project"),
      ])) as WorkerVersion | null;
      if (!now) throw new Error("The project has no Worker any more");
      if (now.version === ctx.state.get("version")) return;
      const files = await ctx.files(FILES);
      stop(ctx, "The Worker was built again");
      await writeBytes(files, APP, now.code);
      await writeBytes(files, `${APP}.map`, now.map);
      if (!ctx.state.get("revision")) ctx.state.put("revision", crypto.randomUUID());
      ctx.state.put("config", now.config);
      ctx.state.put("version", now.version);
    })
    .finally(() => {
      if (its.taking?.done === done) its.taking = undefined;
    });
  its.taking = { version, done };
  return done;
}

/** What the Worker and its Durable Objects call, for the time of an event. */
function hostOf(ctx: Ctx, version: string): HostCalls {
  return {
    log: async (lines) => {
      const entries: Entry[] = [];
      for (const { thrown, ...line } of lines) {
        const { path, line: at, stack } = await placed(ctx, thrown);
        entries.push({ ...line, path, line: at, ...(line.level === "error" && { stack }) });
      }
      note(ctx, version, entries);
    },
    object: (className, id, name, event) => object(ctx, className, id, name, event),
    alarm: async (className, id, name, at) => {
      known(ctx, className, id, name);
      sql(ctx, "update objects set alarm = ?, tries = 0 where facet = ?", at, `${className}/${id}`);
      plan(ctx);
      announce(ctx);
    },
    asset: (request) => assetOf(ctx, request),
  };
}

const assetOf = async (ctx: Ctx, { url, method, headers }: Asked): Promise<Answered> => {
  if (method !== "GET" && method !== "HEAD") return { status: 405, headers: [] };
  const accept = headers.find(([name]) => name.toLowerCase() === "accept")?.[1] ?? "";
  const asked = [ctx.appRuntime, ctx.state.get("project"), url, accept.includes("text/html")];
  const its = (await ctx.ask(ASSET, asked)) as Answered | null;
  return its ?? { status: 404, headers: [] };
};

/** Why the bundle does not start: the host tells no place. */
async function why(ctx: Ctx, e: unknown): Promise<Thrown> {
  const { worker } = loaded(ctx, CHECK);
  const entrypoint = worker.getEntrypoint() as unknown as { why(): Promise<Thrown | null> };
  try {
    return (await entrypoint.why()) ?? { name: "Error", message: messageOf(e) };
  } catch (again) {
    return { name: "Error", message: messageOf(again) };
  } finally {
    letGo(entrypoint);
    worker.dispose?.();
  }
}

const words = (text: string): Uint8Array => new TextEncoder().encode(text);
/** An answer that says why there is none. */
type Said = Answered & { said?: true };
const said = (status: number, text: string): Said => ({
  said: true,
  status,
  headers: [["content-type", "text/plain; charset=utf-8"]],
  body: words(text),
});

/** Changes the variables: the Worker starts again with them. */
function change(ctx: Ctx, variables: Variable[]): void {
  stop(ctx, "Its variables were changed");
  awakeOf(ctx).secrets = undefined;
  ctx.state.put("variables", variables);
  ctx.state.put("revision", crypto.randomUUID());
  // one that waited for a secret may need it no more
  plan(ctx);
  announce(ctx);
}

/** How many requests of visitors each instance answers now, by its name. */
const visits = new Map<string, number>();

/** What a visitor with no account gets: an error's reason is in the log alone. */
async function visited(ctx: Ctx, answering: () => Promise<Said>): Promise<Answered> {
  const name = `${ctx.appRuntime}:${ctx.key}`;
  const now = visits.get(name) ?? 0;
  if (now >= MAX_VISITS) return plain(503);
  visits.set(name, now + 1);
  try {
    const { said: why, ...answered } = await answering();
    return why ? plain(answered.status) : answered;
  } finally {
    const left = (visits.get(name) ?? 1) - 1;
    if (left) visits.set(name, left);
    else visits.delete(name);
  }
}
const plain = (status: number): Answered => {
  const { said: _, ...answered } = said(
    status,
    status === 503 ? "This page can't answer now: try again later" : "This page could not be shown",
  );
  return answered;
};

/** What the Worker answers. An error is an answer too: who asks may read the project. */
async function answer(ctx: Ctx, request: Asked): Promise<Said> {
  try {
    await unlocked(ctx);
  } catch (e) {
    const thrown = { name: "Error", message: messageOf(e) };
    return said(503, await failure(ctx, ctx.state.get("version"), thrown));
  }
  const { worker, version } = loaded(ctx);
  const started = Date.now();
  let answered: Said;
  const entrypoint = worker.getEntrypoint() as unknown as LoadedWorker;
  try {
    const told = await inTime(ctx, version, () => entrypoint.answer(request, hostOf(ctx, version)));
    answered =
      "thrown" in told ? said(500, await failure(ctx, version, told.thrown)) : { ...told.value };
    letGo(told);
  } catch (e) {
    const over = ctx.state.get("version") !== version;
    answered = over
      ? said(503, "The Worker was built again while it answered")
      : said(500, await failure(ctx, version, await why(ctx, e)));
  } finally {
    letGo(entrypoint);
  }
  const { pathname, search } = new URL(request.url);
  const text = `${request.method} ${pathname}${search} ${answered.status} ${Date.now() - started} ms`;
  note(ctx, version, [{ at: started, level: "request", text }]);
  return answered;
}

/** What a request gets: a static file, else what the Worker answers. */
async function answers(ctx: Ctx, project: string, version: string, request: Asked): Promise<Said> {
  if (scriptsHost(ctx.loader) !== "on") return said(503, "Workers do not run on this host");
  if (ctx.state.get("project") !== project) ctx.state.put("project", project);
  await take(ctx, version);
  resume(ctx);
  if (ctx.state.get("config")?.assets) {
    const file = await assetOf(ctx, request);
    if (file.status !== 404 && file.status !== 405) return file;
  }
  return answer(ctx, request);
}

// ---- its Durable Objects ---------------------------------------------------------------------------

/** Remembers the object: its data is there to erase, its alarm to keep. */
function known(ctx: Ctx, className: string, id: string, name: string | null): string {
  const facet = `${className}/${id}`;
  sql(
    ctx,
    "insert into objects (facet, class, id, name) values (?, ?, ?, ?) on conflict (facet) do update set name = coalesce(name, excluded.name)",
    ...[facet, className, id, name],
  );
  return facet;
}

/** An event of a Durable Object: it starts, on the code of now, unless it runs. */
async function object(
  ctx: Ctx,
  className: string,
  id: string,
  name: string | null,
  event: ObjectEvent,
): Promise<Told<unknown>> {
  const { facets } = ctx;
  if (!facets)
    return { thrown: { name: "Error", message: "This host runs no Durable Objects of a project" } };
  const facet = known(ctx, className, id, name);
  const { version } = loaded(ctx);
  const running = awakeOf(ctx).facets;
  if ((running.get(facet) ?? version) !== version)
    facets.abort(facet, new Error("The Worker was built again"));
  running.set(facet, version);
  const stub = facets.get(facet, async () => {
    const props: ObjectProps = { id, name };
    return { class: loaded(ctx).worker.getDurableObjectClass?.(classOf(className), { props }) };
  }) as LoadedObject;
  try {
    return await stub.statewalkerEvent(event, hostOf(ctx, version));
  } catch (e) {
    return { thrown: { name: "Error", message: `${className}: ${messageOf(e)}` } };
  } finally {
    letGo(stub);
  }
}

/** Sets the instance's alarm to the first of its objects'. */
function plan(ctx: Ctx): void {
  const [row] = sql(ctx, "select min(alarm) as at from objects");
  if (row?.at == null || ctx.state.get("paused")) ctx.alarm.delete();
  else ctx.alarm.set(Number(row.at));
}

/** The project is there: the alarms come again. */
function resume(ctx: Ctx): void {
  if (!ctx.state.get("paused")) return;
  ctx.state.put("paused", false);
  plan(ctx);
}

/** Whether the alarms may ring now: not those of a project that is gone, nor before the vault gave the
 * secrets. Such an alarm stays, and counts no try. */
async function ready(ctx: Ctx): Promise<boolean> {
  // set before anything is asked: an instance that ends in the middle loses none
  ctx.alarm.set(Date.now() + LOCKED);
  const project = ctx.state.get("project");
  try {
    if (!(await ctx.ask(RINGING, [ctx.appRuntime, project, ctx.key]))) {
      stop(ctx, "The project has no Worker any more");
      ctx.state.put("paused", true);
      plan(ctx);
      return false;
    }
  } catch (e) {
    console.error(
      `${ID}: the alarms of ${project} come, as it can't be told whether it is gone:`,
      e,
    );
  }
  try {
    await unlocked(ctx);
    return true;
  } catch (e) {
    const text = messageOf(e);
    const [last] = sql(ctx, "select text from log order by n desc limit 1");
    if (last?.text !== text)
      note(ctx, ctx.state.get("version"), [{ at: Date.now(), level: "error", text }]);
    return false;
  }
}

/** Runs the alarms that are due; one that fails comes again, later each time. */
async function ring(ctx: Ctx): Promise<void> {
  const due = sql(ctx, "select * from objects where alarm <= ? order by alarm", Date.now());
  // kept before anything runs: an instance that ends in the middle loses none
  const later = (tries: number) => (tries < TRIES ? Date.now() + RETRY * 2 ** tries : null);
  for (const { facet, tries } of due)
    sql(
      ctx,
      "update objects set alarm = ?, tries = tries + 1 where facet = ?",
      later(Number(tries)),
      facet,
    );
  plan(ctx);
  await Promise.all(
    due.map(async (row) => {
      const [className, id, name] = [row.class, row.id, row.name] as [
        string,
        string,
        string | null,
      ];
      const [retryCount, facet] = [Number(row.tries), row.facet];
      const version = ctx.state.get("version");
      const event: ObjectEvent = { kind: "alarm", info: { isRetry: retryCount > 0, retryCount } };
      const go = () => object(ctx, className, id, name, event);
      const told = await inTime(ctx, version, go).catch(
        (e): Told<unknown> => ({ thrown: { name: "Error", message: messageOf(e) } }),
      );
      const label = `${className} ${name ?? id.slice(0, 8)}`;
      if ("thrown" in told) {
        // the one it set before it failed stands
        sql(
          ctx,
          "update objects set alarm = coalesce(alarm, ?), tries = ? where facet = ?",
          ...[later(retryCount), retryCount + 1, facet],
        );
        await failure(ctx, version, told.thrown, label);
      } else
        sql(
          ctx,
          // unless it set another one meanwhile, which took the count back
          "update objects set alarm = case when tries = 0 then alarm else null end, tries = 0 where facet = ?",
          facet,
        );
    }),
  );
  plan(ctx);
  announce(ctx);
}

/** Whether the project of instance `key` has anything that nobody can build again. */
const holds = (ctx: Ctx, key: string): Promise<boolean> =>
  instancesOf<typeof server>(ctx).get(key).used();

const methods = {
  /** The main instance's: a request of the preview to the Worker of the project it names. The runtime
   * let through a caller who may read that project and the Worker's module. */
  fetch: async (ctx, forwarded: ForwardedRequest): Promise<ForwardedResponse> => {
    const asked = pageRequest(forwarded);
    // no agent runs a person's code unseen
    if (!asked || ctx.key !== undefined || ctx.envelope.agent !== undefined) return { status: 404 };
    const { project, file, ...request } = asked;
    const its = pathIn(project, file);
    if (!its) return { status: 404 };
    const version = (await ctx.ask(ANSWERING, [ctx.appRuntime, project, its])) as string | null;
    if (!version) return { status: 404 };
    if ((request.body?.length ?? 0) > MAX_BODY) return { status: 413 };
    const worker = instancesOf<typeof server>(ctx).get(await keyAt(ctx, project));
    const answered = await worker.answer(project, version, request);
    if ((answered.body?.length ?? 0) > MAX_BODY) return { status: 502 };
    return pageAnswer(answered);
  },
  /** A project's instance's. A static file answers first. */
  answer: async (ctx, project: string, version: string, request: Asked): Promise<Answered> => {
    const { said: _, ...answered } = await answers(ctx, project, version, request);
    return answered;
  },
  visit: (ctx, project: string, version: string, request: Asked): Promise<Answered> =>
    visited(ctx, () => answers(ctx, project, version, request)),
  /** An alarm of one of its Durable Objects came. */
  alarm: async (ctx): Promise<void> => {
    if (ctx.key !== undefined && scriptsHost(ctx.loader) === "on" && (await ready(ctx)))
      await ring(ctx);
  },

  objects: (ctx): ObjectInfo[] =>
    sql(ctx, "select class, id, name, alarm from objects order by class, name, id").map((row) => ({
      class: row.class as string,
      id: row.id as string,
      ...(row.name != null && { name: row.name as string }),
      ...(row.alarm != null && { alarm: Number(row.alarm) }),
    })),
  log: (ctx, after: number, limit: number): LogLine[] =>
    sql(
      ctx,
      "select * from log where n > ? order by n desc limit ?",
      Math.max(after, ctx.state.get("cleared")),
      limit,
    )
      .map(lineOf)
      .reverse(),
  failing: (ctx, version: string): LogLine[] =>
    sql(
      ctx,
      "select *, max(n) as n from log where n > ? and level = 'error' and version = ? and path is not null group by path, line, text order by n desc limit 20",
      ctx.state.get("cleared"),
      version,
    ).map(lineOf),
  clear: (ctx): void => {
    dropCleared(ctx);
    const [last] = sql(ctx, "select max(n) as n from log");
    ctx.state.put("cleared", Number(last?.n ?? 0));
    ctx.state.put("clearedAt", Date.now());
    announce(ctx);
  },
  unclear: (ctx): void => {
    ctx.state.put("cleared", 0);
    announce(ctx);
  },
  erase: async (ctx): Promise<number> => {
    stop(ctx, "Its data was erased");
    const all = sql(ctx, "select facet from objects");
    for (const { facet } of all) await ctx.facets?.delete?.(facet as string);
    sql(ctx, "delete from objects");
    plan(ctx);
    announce(ctx);
    return all.length;
  },

  variables: (ctx): Variable[] => ctx.state.get("variables"),
  setVariable: (ctx, variable: Variable): void => {
    const others = ctx.state.get("variables").filter(({ name }) => name !== variable.name);
    const all = [...others, variable].sort((a, b) => (a.name < b.name ? -1 : 1));
    change(ctx, all);
  },
  removeVariable: (ctx, name: string): boolean => {
    const had = ctx.state.get("variables");
    const left = had.filter((v) => v.name !== name);
    if (left.length !== had.length) change(ctx, left);
    return left.length !== had.length;
  },
  use: async (ctx, project: string, version: string): Promise<void> => {
    if (ctx.state.get("project") !== project) ctx.state.put("project", project);
    if (version) {
      await take(ctx, version);
      ctx.state.put("paused", false);
      plan(ctx);
    } else {
      stop(ctx, "The project has no Worker any more");
      ctx.state.put("version", "");
      ctx.state.put("config", null);
      ctx.alarm.delete();
    }
  },

  /** The main instance's. */
  forget: async (ctx, uri: string): Promise<void> => {
    await ctx.instances.delete(await leave(ctx, uri));
  },
  host: (ctx) => scriptsHost(ctx.loader),
  keyOf: (ctx, uri: string) => {
    know(ctx, uri);
    return keyAt(ctx, uri);
  },
  moved: async (ctx, folders: FileMove[], projects: FileMove[]): Promise<void> => {
    await follow(ctx, folders, projects, (key) => holds(ctx, key));
    // an alarm may come before a request tells an instance where its project is now
    for (const uri of ctx.state.get("known"))
      if (folders.some(({ to }) => uri === to || uri.startsWith(`${to}/`)))
        await instancesOf<typeof server>(ctx)
          .get(await keyAt(ctx, uri))
          .at(uri);
  },
  /** A project's instance's: its folder is `uri` now. */
  at: (ctx, uri: string): void => {
    if (!ctx.state.get("project")) return;
    ctx.state.put("project", uri);
    resume(ctx);
  },
  used: (ctx): boolean =>
    sql(ctx, "select 1 from objects limit 1").length > 0 || ctx.state.get("variables").length > 0,
} satisfies ServerOf<WorkerApi, typeof state>;

export const server = defineServer(methods, { state });
