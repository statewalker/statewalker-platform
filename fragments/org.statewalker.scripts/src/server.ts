// The scripts fragment's server part (statewalker/statewalker-root#1143, points 9 to 11). Its main
// instance keeps the build's state; each project has an instance of its own (`projectKey`), which
// bundles its scripts, holds their versions, and runs them, keeping each run with its log. A run
// belongs to the process it started in: found unfinished by another, it is `interrupted`.

import {
  changed,
  defineServer,
  failed,
  fromBase64,
  instancesOf,
  type ServerContext,
  type ServerOf,
  toBase64,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { Problem } from "@statewalker/fragment.build/api";
import { lentFiles, readText, stateServer, writeBytes } from "@statewalker/fragment.build/builder";
import {
  type Deploy,
  ID,
  KEPT_DAYS,
  KEPT_VERSIONS,
  type LogLine,
  MAX_LINES,
  type ProjectData,
  type ProjectScripts,
  type RunError,
  type RunState,
  type ScriptRun,
  type ScriptRunDetails,
  ScriptsChanged,
  type ScriptsState,
  type ScriptsVersion,
} from "./api.js";
import { bundleScripts, type Pins } from "./bundling.js";
import {
  batch,
  blobs,
  type DataExport,
  deleteBlob,
  exported,
  getBlob,
  imported,
  putBlob,
  query,
  type Row,
  type Statement,
  tables,
} from "./data.js";
import { type RunCalls, SCRIPTS_MODULE } from "./harness.js";
import { scriptsHost } from "./host.js";
import { type RunningScript, runScript } from "./runner.js";
import { dataKey, isDataKey } from "./scripts.js";
import { traced } from "./trace.js";

interface Version {
  id: string;
  /** When it was built (ms). */
  at: number;
  files: string[];
  /** The git commit it was built from, once known. */
  commit?: string;
}

/** What a project's instance keeps besides its runs. */
const state = {
  /** The project's folder. */
  project: s.string({ default: "" }),
  /** The last versions, the newest first. */
  versions: s.json<Version[]>({ type: "array" }, { default: [] }),
  /** The version in use. */
  inUse: s.string({ default: "" }),
  /** What the last good build made: building the same again puts nothing in use. */
  built: s.string({ default: "" }),
  /** The versions of the packages it was built with. */
  pins: s.json<Pins>({ type: "object" }, { default: {} }),
};
type Ctx = ServerContext<typeof state>;

const VERSIONS = { backend: "sqlite", root: "versions" } as const;

const DAY = 24 * 60 * 60 * 1000;
/** How often a run that writes its log is announced, at most (ms). */
const ANNOUNCE = 300;

// ---- the runs ------------------------------------------------------------------------------------

/** The instances whose tables are there, by their state: a purge, which drops the tables, gives
 * the instance a new one. */
const withTables = new WeakSet<object>();
function sql(ctx: Ctx, query: string, ...values: unknown[]): Record<string, unknown>[] {
  if (!withTables.has(ctx.state)) {
    ctx.storage.sql.exec(
      "create table if not exists runs (id text primary key, file text not null, version text not null, state text not null, started integer not null, ended integer, by text, input text, answer text, error text, dropped integer not null default 0)",
    );
    ctx.storage.sql.exec("create index if not exists runs_started on runs (started)");
    ctx.storage.sql.exec(
      "create table if not exists log (run text not null, n integer not null, at integer not null, level text not null, text text not null, primary key (run, n))",
    );
    withTables.add(ctx.state);
  }
  return ctx.storage.sql.exec(query, ...values).toArray();
}

const COLUMNS = "id, file, version, state, started, ended, by, error";

const runOf = (row: Record<string, unknown>): ScriptRun => ({
  id: row.id as string,
  file: row.file as string,
  version: row.version as string,
  state: row.state as RunState,
  started: Number(row.started),
  ...(row.ended != null && { ended: Number(row.ended) }),
  ...(row.by != null && { by: row.by as string }),
  ...(row.error != null && { error: JSON.parse(row.error as string) as RunError }),
});

/** The runs of this process, by the instance's name and the run's id. */
const running = new Map<string, { its: RunningScript; ended: Promise<void>; version: string }>();
const nameOf = (ctx: Ctx, run: string) => `${ctx.appRuntime}:${ctx.key}/${run}`;

/** Ends the runs that another process, stopped since, left unfinished. */
function settle(ctx: Ctx): void {
  for (const { id } of sql(ctx, "select id from runs where state = 'running'"))
    if (!running.has(nameOf(ctx, id as string)))
      sql(ctx, "update runs set state = 'interrupted' where id = ?", id);
}

function details(ctx: Ctx, run: string): ScriptRunDetails | null {
  settle(ctx);
  const [row] = sql(ctx, `select ${COLUMNS}, input, answer, dropped from runs where id = ?`, run);
  if (!row) return null;
  const log = sql(ctx, "select at, level, text from log where run = ? order by n", run);
  return {
    ...runOf(row),
    ...(row.input != null && { input: row.input as string }),
    ...(row.answer != null && { answer: row.answer as string }),
    log: log.map(({ at, level, text }) => ({
      at: Number(at),
      level: level as LogLine["level"],
      text: text as string,
    })),
    dropped: Number(row.dropped),
  };
}

/** Forgets the runs older than `KEPT_DAYS`. */
function forget(ctx: Ctx): void {
  const before = Date.now() - KEPT_DAYS * DAY;
  sql(ctx, "delete from log where run in (select id from runs where started < ?)", before);
  sql(ctx, "delete from runs where started < ?", before);
}

const announce = (ctx: Ctx) =>
  ctx.emit(changed(ScriptsChanged, { project: ctx.state.get("project") }));

/** Keeps a run's log as it comes, `MAX_LINES` of it, and tells the open views now and then. */
function logger(ctx: Ctx, run: string) {
  let kept = 0;
  let told = 0;
  return async (lines: { at: number; level: string; text: string }[], dropped: number) => {
    const fits = lines.slice(0, MAX_LINES - kept);
    for (const { at, level, text } of fits)
      sql(ctx, "insert into log values (?, ?, ?, ?, ?)", run, kept++, at, level, text);
    const left = lines.length - fits.length + dropped;
    if (left) sql(ctx, "update runs set dropped = dropped + ? where id = ?", left, run);
    if (Date.now() - told < ANNOUNCE) return;
    told = Date.now();
    announce(ctx);
  };
}

// ---- the versions --------------------------------------------------------------------------------

const hashOf = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .slice(0, 6)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const inUse = ({ state }: Ctx): Version | undefined =>
  state.get("versions").find((v) => v.id === state.get("inUse"));

const textOf = async (ctx: Ctx, path: string) => {
  const text = await readText(await ctx.files(VERSIONS), path);
  if (text === undefined) throw new Error("This version of the scripts is gone");
  return text;
};

const told = (ctx: Ctx, { id, at, commit }: Version): ScriptsVersion => ({
  id,
  at,
  ...(commit && { commit }),
  used: id === ctx.state.get("inUse"),
});

/** Keeps `versions`, the newest first: the last ones, the one in use and those that run. */
async function keep(ctx: Ctx, versions: Version[]): Promise<void> {
  const mine = `${ctx.appRuntime}:${ctx.key}/`;
  const needed = new Set([ctx.state.get("inUse")]);
  for (const [name, { version }] of running) if (name.startsWith(mine)) needed.add(version);
  const kept = versions.filter(({ id }, i) => i < KEPT_VERSIONS || needed.has(id));
  ctx.state.put("versions", kept);
  if (kept.length === versions.length) return;
  const storage = await ctx.files(VERSIONS);
  for (const old of versions.filter((v) => !kept.includes(v))) {
    await storage.remove(`/${old.id}.js`);
    await storage.remove(`/${old.id}.js.map`);
  }
}

/** What the runtime asks of a project's instance: the builder, and what follows its commits. */
export interface BuildApi {
  /** Bundles the scripts of project `uri`, its files lent under `files`. A good bundle is a version,
   * in use from then on with `deploy` "save". */
  build(
    uri: string,
    files: string,
    scripts: string[],
    deploy: Deploy,
  ): Promise<{ version?: string; problems: Problem[] }>;
  /** `version` was built from the files of `commit`. */
  committed(version: string, commit: string): Promise<void>;
}

/** What a script's run asks of its project's data instance. */
export interface DataCalls {
  batch(statements: Statement[]): Promise<Row[][]>;
  putBlob(key: string, bytes: Uint8Array): Promise<void>;
}

/** A project's data, for a run of its scripts. */
function dataOf(ctx: Ctx): Omit<RunCalls, "log"> {
  const data = instancesOf<typeof server>(ctx).get(dataKey(ctx.key ?? ""));
  return {
    sql: (statements) => data.batch(statements),
    blobs: (prefix) => data.blobs(prefix),
    getBlob: (key) => data.getBlob(key),
    putBlob: (key, bytes) => data.putBlob(key, bytes),
    deleteBlob: (key) => data.deleteBlob(key),
  };
}

const methods = {
  // the data instance's
  tables: (ctx) => tables(ctx),
  blobs: (ctx, prefix) => blobs(ctx, prefix),
  query: async (ctx, sql, values, writes) => {
    try {
      const rows = await query(ctx, sql, values, writes);
      return rows === "writes" ? failed("writes", {}) : rows;
    } catch (e) {
      return failed("bad-sql", { reason: String((e as Error)?.message ?? e) });
    }
  },
  getBlob: (ctx, key) => getBlob(ctx, key),
  deleteBlob: (ctx, key) => deleteBlob(ctx, key),
  batch: (ctx, statements): Promise<Row[][]> => batch(ctx, statements),
  putBlob: (ctx, key, bytes): Promise<void> => putBlob(ctx, key, bytes),

  /** The main instance's: erases a data instance. */
  eraseOf: async ({ instances }, key: string): Promise<void> => {
    if (isDataKey(key)) await instances.delete(key);
  },

  // the runtime's export and import: the data alone; versions are built anew, runs stay behind
  export: async (ctx): Promise<DataExport | null> =>
    isDataKey(ctx.key) ? exported(ctx, toBase64) : null,
  import: async (ctx, data: DataExport | null): Promise<void> => {
    if (data && isDataKey(ctx.key)) await imported(ctx, data, fromBase64);
  },

  build: async (ctx, uri, files, scripts, deploy) => {
    const { state } = ctx;
    const bundled = await bundleScripts(lentFiles(ctx.ask, files), scripts, state.get("pins"));
    const { built, problems } = bundled;
    if (!built) return { problems };
    const { code, map, pins } = built;
    const id = await hashOf(code);
    state.put("project", uri);
    state.put("pins", pins);
    // the same again: an earlier version that a person put in use stays
    if (id === state.get("built")) return { version: id, problems };
    const storage = await ctx.files(VERSIONS);
    await writeBytes(storage, `${id}.js`, code);
    await writeBytes(storage, `${id}.js.map`, map);
    const all = [
      { id, at: Date.now(), files: scripts },
      ...state.get("versions").filter((v) => v.id !== id),
    ];
    state.put("built", id);
    if (deploy === "save") state.put("inUse", id);
    await keep(ctx, all);
    announce(ctx);
    return { version: id, problems };
  },

  committed: (ctx, version, commit): void => {
    const versions = ctx.state.get("versions");
    if (!versions.some((v) => v.id === version && !v.commit)) return;
    ctx.state.put(
      "versions",
      versions.map((v) => (v.id === version ? { ...v, commit } : v)),
    );
    announce(ctx);
  },

  versions: (ctx) => ctx.state.get("versions").map((v) => told(ctx, v)),

  use: (ctx, version) => {
    const all = ctx.state.get("versions");
    const wanted = version === undefined ? all[0] : all.find((v) => v.id === version);
    if (!wanted) return failed("no-version", { version: version ?? "" });
    if (wanted.id !== ctx.state.get("inUse")) {
      ctx.state.put("inUse", wanted.id);
      announce(ctx);
    }
    return told(ctx, wanted);
  },

  state: (ctx): ScriptsState => {
    settle(ctx);
    const version = inUse(ctx);
    const last = sql(
      ctx,
      `select ${COLUMNS}, max(started) from runs group by file order by started`,
    ).map(runOf);
    return {
      host: scriptsHost(ctx.loader),
      ...(version && { version: version.id, built: version.at }),
      files: version?.files ?? [],
      last: Object.fromEntries(last.map((run) => [run.file, run])),
    };
  },

  start: (ctx, file, input, seconds) => {
    const { loader, envelope } = ctx;
    const host = scriptsHost(loader);
    if (host !== "on" || !loader) return failed(host === "off" ? "off" : "none", {});
    const version = inUse(ctx);
    if (!version) return failed(ctx.state.get("built") ? "not-used" : "not-built", {});
    if (!version.files.includes(file)) return failed("no-script", { file });
    settle(ctx);
    forget(ctx);
    const id = crypto.randomUUID();
    sql(
      ctx,
      "insert into runs (id, file, version, state, started, by, input) values (?, ?, ?, 'running', ?, ?, ?)",
      id,
      file,
      version.id,
      Date.now(),
      envelope.principal ?? null,
      input ?? null,
    );
    const its = runScript({
      loader,
      bundle: `${ID}/${ctx.appRuntime}:${ctx.key}@${version.id}`,
      code: () => textOf(ctx, `${version.id}.js`),
      file,
      ...(input !== undefined && { input }),
      time: seconds * 1000,
      calls: { log: logger(ctx, id), ...dataOf(ctx) },
    });
    const name = nameOf(ctx, id);
    const ended = its.done
      .then(async ({ answer, error, stopped }) => {
        const told =
          error &&
          traced(
            error,
            SCRIPTS_MODULE,
            await textOf(ctx, `${version.id}.js.map`).catch(() => "{}"),
          );
        sql(
          ctx,
          "update runs set state = ?, ended = ?, answer = ?, error = ? where id = ?",
          stopped ? "stopped" : error ? "failed" : "ok",
          Date.now(),
          answer ?? null,
          told ? JSON.stringify(told) : null,
          id,
        );
      })
      .catch((e) => console.error(`${ID}: a run's end was not kept:`, e))
      .then(() => {
        running.delete(name);
        announce(ctx);
      });
    running.set(name, { its, ended, version: version.id });
    announce(ctx);
    return details(ctx, id) as ScriptRunDetails;
  },

  wait: async (ctx, run) => {
    await running.get(nameOf(ctx, run))?.ended;
    return details(ctx, run);
  },

  runs: (ctx, file, limit) => {
    settle(ctx);
    const of = file === undefined ? "" : "where file = ?";
    const values = file === undefined ? [limit] : [file, limit];
    return sql(
      ctx,
      `select ${COLUMNS} from runs ${of} order by started desc, rowid desc limit ?`,
      ...values,
    ).map(runOf);
  },

  run: (ctx, run) => details(ctx, run),

  stop: async (ctx, run) => {
    const now = running.get(nameOf(ctx, run));
    now?.its.stop();
    await now?.ended;
    return details(ctx, run);
  },
} satisfies ServerOf<ProjectScripts & ProjectData & DataCalls & BuildApi, typeof state>;

export const server = defineServer({ ...stateServer, ...methods }, { state });
