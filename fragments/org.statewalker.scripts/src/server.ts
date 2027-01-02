// The scripts fragment's server part (statewalker/statewalker-root#1143, points 9 to 11). Its main
// instance keeps the build's state; each project has an instance of its own (`projectKey`), which
// bundles its scripts, holds their versions, and runs them, keeping each run with its log. A run
// belongs to the process it started in: found unfinished by another, it is `interrupted`.

import {
  changed,
  defineServer,
  type ForwardedRequest,
  type ForwardedResponse,
  failed,
  fromBase64,
  instancesOf,
  isFailed,
  pathIn,
  type ServerContext,
  type ServerOf,
  toBase64,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { Problem } from "@statewalker/fragment.build/api";
import { lentFiles, readText, stateServer, writeBytes } from "@statewalker/fragment.build/builder";
import { type PageAnswer, pageAnswer, pageRequest } from "@statewalker/fragment.preview/pages";
import type { FileMove } from "@statewalker/system.files/api";
import { bundledAgain } from "./again.js";
import {
  type Asker,
  aiLeft,
  aiRefusal,
  aiRefusesOnly,
  aiState,
  aiUsed,
  askerOf,
  countAi,
} from "./ai-limits.js";
import {
  AT_A_TIME,
  type Connection,
  DataMade,
  DEFAULT_LIMITS,
  type Deploy,
  ID,
  KEPT_REQUESTS,
  KEPT_VERSIONS,
  type Limits,
  type LogLine,
  MAX_ACTS,
  MAX_BODY,
  MAX_LINE,
  MAX_LOG,
  MAX_SOURCES,
  MAX_VARIABLES,
  MAX_WAITING,
  type MadeFile,
  MadeMoved,
  type ProjectData,
  type ProjectScripts,
  type RunError,
  RunScript,
  type RunState,
  RunsWait,
  type Schedule,
  ScheduleFailing,
  ScheduleRan,
  type ScriptRun,
  type ScriptRunDetails,
  type ScriptsBundle,
  ScriptsChanged,
  type ScriptsState,
  type ScriptsVersion,
} from "./api.js";
import { bundleScripts, hashOf, type Pins } from "./bundling.js";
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
  tables,
} from "./data.js";
import { EMPTY_GRANT, namesOf, notesIn, type ScriptGrant } from "./grant.js";
import {
  type AiAsk,
  type Answered,
  type DataAsk,
  type Given,
  located,
  type Outcome,
  type PlatformAsk,
  type RunCalls,
  SCRIPTS_MODULE,
  type ScriptRequest,
} from "./harness.js";
import { scriptsHost } from "./host.js";
import { follow, keyAt, know, leave, places } from "./keys.js";
import {
  isAction,
  type Made,
  type MadeProblem,
  madeBy,
  madeKey,
  readsOne,
  typeOf,
  usedFirst,
} from "./loaders.js";
import type { Answering } from "./page.js";
import type { Asked, secretsOf } from "./platform.js";
import { type RunningScript, runScript } from "./runner.js";
import { nextRun, type Trigger } from "./schedules.js";
import {
  ACTING,
  ANSWERING,
  dataKey,
  FOLLOWED,
  isDataKey,
  type Portable,
  SECRETS,
  THINKING,
} from "./scripts.js";
import { makeTables } from "./tables.js";
import { rebundledBy, traced } from "./trace.js";

interface Version {
  id: string;
  /** When it was built (ms). */
  at: number;
  files: string[];
  /** The git commit it was built from, once known. */
  commit?: string;
}

/** A schedule as it is kept: as the manifest has it, and where it stands. */
interface Kept extends Schedule {
  /** Who turned it on. */
  by?: string;
  /** They were told that it fails. */
  told?: boolean;
}

/** A variable as it is kept: a secret's value is in the owner's vault alone. */
type KeptVariable = { name: string; value: string } | { name: string; secret: true };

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
  schedules: s.json<Kept[]>({ type: "array" }, { default: [] }),
  /** The limits of the runs, as the runtime last said. */
  limits: s.json<Limits>({ type: "object" }, { default: DEFAULT_LIMITS }),
  /** The versions of the packages it was built with. */
  pins: s.json<Pins>({ type: "object" }, { default: {} }),
  variables: s.json<KeptVariable[]>({ type: "array" }, { default: [] }),
  /** The data sources, by name; a key is in the owner's vault. */
  sources: s.json<Record<string, Connection>>({ type: "object" }, { default: {} }),
  ...aiState,
  grant: s.json<ScriptGrant>({ type: "object" }, { default: EMPTY_GRANT }),
  /** The data files that its scripts made, by the script's path; their bytes are blobs. */
  made: s.json<Record<string, Made>>({ type: "object" }, { default: {} }),
  /** Whether a script's schedule is on, as someone set it last, or the release that brought it: the
   * releases after leave it so, also one that changes its times. */
  choices: s.json<Record<string, boolean>>({ type: "object" }, { default: {} }),
  /** The owner was told that runs wait for a secret. */
  toldWaiting: s.boolean({ default: false }),
  // the main instance's: where the projects' instances are
  ...places,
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
    makeTables(ctx.storage.sql);
    withTables.add(ctx.state);
  }
  return ctx.storage.sql.exec(query, ...values).toArray();
}

const COLUMNS = "id, file, version, state, started, ended, by, agent, error, scheduled, request";

const runOf = (row: Record<string, unknown>): ScriptRun => ({
  id: row.id as string,
  file: row.file as string,
  version: row.version as string,
  state: row.state as RunState,
  started: Number(row.started),
  ...(row.ended != null && { ended: Number(row.ended) }),
  ...(row.by != null && { by: row.by as string }),
  ...(row.agent != null && { agent: row.agent as string }),
  ...(Number(row.scheduled) && { scheduled: true }),
  ...(row.request != null && { request: row.request as string }),
  ...(row.error != null && { error: JSON.parse(row.error as string) as RunError }),
});

type Log = RunCalls["log"];

/** The runs of this process, by the instance's name and the run's id. */
const running = new Map<
  string,
  {
    its: RunningScript;
    ended: Promise<void>;
    version: string;
    log: Log;
    scheduled?: string;
    /** The script whose data file it makes. */
    /** What it reads of the project, of a run that makes a data file. */
    reads?: Reads;
    makes?: string;
  }
>();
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

/** Forgets the runs older than the setting says, and of the requests all but the last. */
function forget(ctx: Ctx): void {
  const old =
    "started < ? or (request is not null and state <> 'running' and rowid not in (select rowid from runs where request is not null order by started desc, rowid desc limit ?))";
  const values = [Date.now() - ctx.state.get("limits").days * DAY, KEPT_REQUESTS];
  sql(ctx, `delete from log where run in (select id from runs where ${old})`, ...values);
  sql(ctx, `delete from runs where ${old}`, ...values);
}

/** `version`: it came in use. */
const announce = (ctx: Ctx, version?: string) => {
  const project = ctx.state.get("project");
  ctx.emit(changed(ScriptsChanged, { project, ...(version && { version }) }));
  // other code makes other data
  if (version !== undefined) dataMoved(ctx);
};
const dataMoved = (ctx: Ctx) => ctx.emit(changed(DataMade, { project: ctx.state.get("project") }));

/** Keeps a run's log as it comes, `most` lines of it and all it did of the platform, and tells the
 * open views now and then. */
function logger(ctx: Ctx, run: string, most: number) {
  let kept = 0;
  let size = 0;
  let n = 0;
  let told = 0;
  return async (lines: { at: number; level: string; text: string }[], dropped: number) => {
    let left = dropped;
    for (const { at, level, text } of lines) {
      if (level !== "act" && (kept >= most || size >= MAX_LOG)) {
        left++;
        continue;
      }
      if (level !== "act") kept++;
      size += text.length;
      sql(ctx, "insert into log values (?, ?, ?, ?, ?)", run, n++, at, level, text);
    }
    if (left) sql(ctx, "update runs set dropped = dropped + ? where id = ?", left, run);
    if (Date.now() - told < ANNOUNCE) return;
    told = Date.now();
    announce(ctx);
  };
}

// ---- the versions --------------------------------------------------------------------------------

const inUse = ({ state }: Ctx): Version | undefined =>
  state.get("versions").find((v) => v.id === state.get("inUse"));

const textOf = async (ctx: Ctx, path: string) => {
  const text = await readText(await ctx.files(VERSIONS), path);
  if (text === undefined) throw new Error("This version of the scripts is gone");
  return text;
};

/** An error of a run of `version`, told by its place in the project's files. */
async function placedError(ctx: Ctx, version: string, error: NonNullable<Outcome["error"]>) {
  const map = await textOf(ctx, `${version}.js.map`).catch(() => "{}");
  const again = rebundledBy(error, SCRIPTS_MODULE)
    ? await textOf(ctx, `${version}.js`)
        .then((code) => bundledAgain(located(code)))
        .catch(() => undefined)
    : undefined;
  return traced(error, SCRIPTS_MODULE, map, again);
}

/** What the build noted of each script of a version. */
const notesOf = async (ctx: Ctx, version: string) =>
  notesIn((await readText(await ctx.files(VERSIONS), `${version}.json`)) || undefined);

/** What the files of `file` were at `version`; the version itself where that was not noted. */
const codeOf = async (ctx: Ctx, version: string, file: string) =>
  (await notesOf(ctx, version)).codes[file] ?? version;

const shownVersion = (ctx: Ctx, { id, at, commit }: Version): ScriptsVersion => ({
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
    await storage.remove(`/${old.id}.json`);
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
  /** The schedules of project `uri` as its manifest has them; a new one is off. */
  follow(uri: string, now: Followed): Promise<void>;
  /** Who turned on the schedule of `file` was told that it fails. */
  told(file: string): Promise<void>;
  /** The owner was told that runs wait for a secret. */
  toldWaiting(): Promise<void>;
  /** The scripts whose data file was not made, by the code in use. */
  notMade(): Promise<MadeProblem[]>;
  /** Files of the project changed (their paths): whether data was made from one of them. */
  touched(paths: string[]): Promise<boolean>;
  /** The version in use, to run elsewhere; none for a project without one. */
  take(): Promise<ScriptsBundle | null>;
  /** The same, with what is set for it. */
  portable(): Promise<(ScriptsBundle & Portable) | null>;
  /** Puts a bundle that was built elsewhere in use, for the project at `uri`; null: no version is. */
  install(uri: string, bundle: ScriptsBundle | null, now: Followed, by?: string): Promise<void>;
  /** Starts the runs that wait for a secret, if the vault gives it now. */
  resumeNow(): Promise<{ runs: string[]; locked?: string }>;
}

/** What the main instance asks of the instance of a project whose page is asked something. */
export interface PageCalls {
  answer(asked: ScriptRequest, by: Answering): Promise<PageAnswer>;
  /** The data file that the script `by.file` makes. */
  load(by: Answering, headers: ScriptRequest["headers"]): Promise<PageAnswer>;
}

/** What a script's run asks of its project's data instance. */
export interface DataCalls {
  asked(ask: DataAsk): Promise<Answered>;
}
const ASKED = { batch, blobs, getBlob, deleteBlob, putBlob } as unknown as Record<
  string,
  (ctx: Ctx, ...args: unknown[]) => unknown
>;

// ---- what a run gets of the platform -------------------------------------------------------------

/** What a run is given, and the keys of the sources it names, which stay on this side. */
interface GivenHere extends Given {
  keys: Record<string, KeptKey>;
}

/** A source's key as a run keeps it, and where it is sent: another address has another key. */
interface KeptKey {
  key: string;
  where: string;
}
const whereOf = (to: Connection | undefined) =>
  JSON.stringify([to?.kind, to && "url" in to && to.url, to && "header" in to && to.header]);

const hasKey = (to: Connection | undefined) => !!to && "key" in to && to.key;

/** The variables for a run of `file`, its secrets asked of the vault: those that its files name.
 * `quick`: without waiting for a person to unlock it. */
async function givenTo(
  ctx: Ctx,
  file: string,
  quick: boolean,
): Promise<GivenHere | { names: string; reason: string }> {
  const variables = ctx.state.get("variables");
  const values: Record<string, string> = {};
  for (const v of variables) if ("value" in v) values[v.name] = v.value;
  const secrets = variables.flatMap((v) => ("value" in v ? [] : [v.name]));
  const keyed = Object.entries(ctx.state.get("sources")).filter(([, to]) => hasKey(to));
  if (!secrets.length && !keyed.length) return { values, secrets, withheld: [], keys: {} };
  const version = inUse(ctx);
  const words = version ? (await notesOf(ctx, version.id)).words[file] : undefined;
  const needed = secrets.filter((name) => words?.includes(name));
  const withheld = secrets.filter((name) => !needed.includes(name));
  const sources = keyed.map(([name]) => name).filter((name) => words?.includes(name));
  const wanted = [...needed, ...sources];
  if (!wanted.length) return { values, secrets: [], withheld, keys: {} };
  const answer = (await ctx.ask(SECRETS, [
    ctx.appRuntime,
    ctx.state.get("project"),
    wanted,
    quick,
  ])) as { values: Record<string, string> } | { locked: string };
  if ("locked" in answer) return { names: wanted.join(", "), reason: answer.locked };
  const of = (names: string[]) =>
    Object.fromEntries(names.map((name) => [name, answer.values[name] as string]));
  const now = ctx.state.get("sources");
  const keys = Object.fromEntries(
    keyed.flatMap(([name, to]) => {
      const [key, where] = [answer.values[name], whereOf(to)];
      // one that was connected anew meanwhile is asked for when the run needs it
      return key !== undefined && whereOf(now[name]) === where ? [[name, { key, where }]] : [];
    }),
  );
  return { values: { ...values, ...of(needed) }, secrets: needed, withheld, keys };
}

const DID = { write: "Wrote", delete: "Deleted", run: "Ran" } as const;

/** What a run does of the platform, for its log; undefined for what only reads. */
function deedOf(ask: PlatformAsk): { does: keyof typeof DID; to: string } | undefined {
  if (ask[0] === "ai") return undefined;
  const [what, target] = ask;
  if (what === "write" || what === "delete" || what === "run") return { does: what, to: target };
  if (what !== "source") return undefined;
  const [how, at] = ask[2];
  if (how === "write" || how === "delete") return { does: how, to: `${target}: ${at}` };
  if (how !== "fetch" || at.method === "GET" || at.method === "HEAD") return undefined;
  return { does: "run", to: `${target}: ${at.method} ${at.url}` };
}

/** The source `name` and its key: one that the script's files do not write is asked of the vault. */
async function sourceFor(ctx: Ctx, name: string, keys: GivenHere["keys"]): Promise<Asked> {
  const to = ctx.state.get("sources")[name];
  if (!to || !hasKey(to)) return { ...(to && { to }) };
  const where = whereOf(to);
  if (keys[name]?.where !== where) {
    const { appRuntime, state } = ctx;
    const asked = [appRuntime, state.get("project"), [name], true];
    const answer = (await ctx.ask(SECRETS, asked)) as Awaited<ReturnType<typeof secretsOf>>;
    if ("locked" in answer) throw new Error(`The source "${name}": ${answer.locked}`);
    // connected anew while the vault was asked: the key may be the one of the other address
    if (whereOf(ctx.state.get("sources")[name]) !== where) return sourceFor(ctx, name, keys);
    keys[name] = { key: answer.values[name] as string, where };
  }
  return { to, key: keys[name]?.key };
}

/** What a run that makes a data file read of the project, and what changed there meanwhile. What it
 * writes itself is not news: its page would be made again for ever. */
class Reads {
  #read = new Set<string>();
  #own = new Set<string>();
  /** Files of the project that changed while it ran, and those of them that no script wrote. */
  readonly changed = new Set<string>();
  readonly outside = new Set<string>();
  /** It asked what an action may change beside the files: the project's database and blobs, or a
   * source. And an action ended while it ran. */
  kept = false;
  acted = false;

  asked([what, path]: PlatformAsk): void {
    if (what === "source") this.kept = true;
    if (what === "run" || what === "source") return;
    let at: string;
    try {
      at = namesOf(path).join("/");
    } catch {
      return; // refused
    }
    if (what === "read") this.#read.add(at);
    else if (what === "list") this.#read.add(`${at}/`);
    else this.#own.add(at);
  }
  /** A command it ran wrote them. */
  wrote(paths: readonly string[]): void {
    for (const path of paths) this.#own.add(path);
  }
  get read(): string[] {
    return [...this.#read].filter((path) => !this.#own.has(path)).slice(0, MAX_READS);
  }
  get own(): string[] {
    return [...this.#own].slice(0, MAX_READS);
  }
  /** Whether what it read is another one already: `changed`, or `outside` alone. */
  old(paths: Set<string>): boolean {
    return (
      (this.acted && this.kept) ||
      readsOne(
        this.read,
        [...paths].filter((path) => !this.#own.has(path)),
      )
    );
  }
}
/** The files noted of a run. */
const MAX_READS = 1000;

/** How long a script's write is known for one until it is told of (following.ts), which a busy host does
 * seconds later, and how long after that, as it may be told twice (ms). */
const WRITTEN = 60_000;
const TOLD = 5_000;
/** The files that scripts wrote lately, by the instance: until when it is no news. A page whose script writes a file at
 * each request would load for ever if that file's change had it load again. */
const written = new Map<string, Map<string, number>>();

/** Notes what a run is about to write, as `noted` does; answers what takes that back, for a write that
 * is refused: the next change of the file is someone else's. */
function wrote(ctx: Ctx, [what, path]: PlatformAsk, news: boolean): (() => void) | undefined {
  if (what === "ai" || what === "run" || what === "source" || what === "read" || what === "list")
    return undefined;
  try {
    const at = namesOf(path).join("/");
    const before = written.get(nameOf(ctx, ""))?.get(at);
    noted(ctx, [at], news);
    return () => {
      const files = written.get(nameOf(ctx, ""));
      if (before === undefined) files?.delete(at);
      else files?.set(at, before);
    };
  } catch {
    return undefined; // refused
  }
}

/** A script writes `paths`: no news to the pages, unless they are `news`. */
function noted(ctx: Ctx, paths: readonly string[], news: boolean): void {
  const name = nameOf(ctx, "");
  const files = written.get(name) ?? new Map<string, number>();
  written.set(name, files);
  const now = Date.now();
  for (const [file, until] of files) if (now > until) files.delete(file);
  for (const path of paths)
    if (news) files.delete(path);
    else files.set(path, now + WRITTEN);
}

/** How long one request of the model may take, in milliseconds. */
const ASK_TIME = 10 * 60_000;

/** The last request of the model of each run, or of each who asks a page, by instance. */
const asking = new Map<string, Promise<unknown>>();

/** Asks once those before it, of the same `line`, are answered: also those that a run which is over
 * left behind, which are counted only then. */
function inLine<T>(line: string, ask: () => Promise<T>): Promise<T> {
  const its = (asking.get(line) ?? Promise.resolve()).then(ask);
  const last = its
    .catch(() => {})
    .then(() => {
      if (asking.get(line) === last) asking.delete(line);
    });
  asking.set(line, last);
  return its;
}

/** `its` answer, or a refusal after a while: a model that never answers does not hold up the others.
 * An answer that comes later is counted all the same. */
async function inTime(its: Promise<Answered>): Promise<Answered> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Answered>((resolve) => {
    timer = setTimeout(() => resolve({ refused: "The model did not answer in time" }), ASK_TIME);
  });
  return Promise.race([its, late]).finally(() => clearTimeout(timer));
}

/** What a run asks of the owner's model: the runtime makes it, while the grant allows more. One
 * request at a time for each run, or for each who asks a page, and so many for the project. What it
 * used is counted, and noted in the run's log. `refusedAlone` is told of a refusal that is of this
 * `asker` and of nobody else. `agent`: who started the run, when an agent did. */
function thinking(
  ctx: Ctx,
  log: Log,
  run: string,
  asker: Asker | undefined,
  over: () => boolean,
  refusedAlone: (why: string) => void,
  agent: string | undefined,
) {
  const one = async (ask: AiAsk): Promise<Answered> => {
    if (over()) return { refused: "This run is over" };
    const { appRuntime, state } = ctx;
    let answer: Answered & { used?: number };
    const why = aiRefusal(ctx, state.get("grant").ai, asker);
    if (why) {
      answer = { refused: why };
      if (aiRefusesOnly(ctx, state.get("grant").ai, asker)) refusedAlone(why);
    } else
      try {
        const folders = Object.entries(state.get("sources")).flatMap(([name, to]) =>
          to.kind === "folder" ? [[name, to.uri]] : [],
        );
        const left = aiLeft(ctx, state.get("grant").ai, asker);
        const its = Object.fromEntries(folders);
        const asked = [appRuntime, state.get("project"), ask, its, left, agent];
        answer = (await ctx.ask(THINKING, asked)) as Answered & { used: number };
      } catch (e) {
        answer = { refused: String((e as Error)?.message ?? e) };
      }
    const { used = 0, ...its } = answer;
    countAi(ctx, asker, used);
    const text = [
      ...("refused" in its ? [`Refused: ${its.refused}`] : []),
      ...(used ? [`Asked the model: ${used} tokens`] : []),
    ].join("\n");
    if (text) await log([{ at: Date.now(), level: "act", text: text.slice(0, MAX_LINE) }], 0);
    return its;
  };
  const line = nameOf(ctx, asker ? `ask ${asker.who}` : `ask ${run}`);
  return (ask: AiAsk): Promise<Answered> =>
    inLine(line, () => inTurn(`${waits(ctx)}/ask`, () => inTime(one(ask))));
}

/** What a run asks of the platform: the runtime does it, under the grant as it stands now. Each
 * write and each command is noted in the run's log, done or refused. */
function platform(
  ctx: Ctx,
  log: Log,
  { values, secrets, keys }: GivenHere,
  think: (ask: AiAsk) => Promise<Answered>,
  {
    reads,
    acts: isAct,
    agent,
  }: { reads?: Reads | undefined; acts: boolean; agent?: string | undefined },
) {
  let acts = 0;
  const hide = (text: string) =>
    secrets.reduce((t, name) => t.replaceAll(values[name] as string, "•••"), text);
  return async (ask: PlatformAsk): Promise<Answered> => {
    if (ask[0] === "ai") return think(ask[1]);
    const deed = deedOf(ask);
    if (deed && ++acts > MAX_ACTS)
      return { refused: `A run writes files and runs commands ${MAX_ACTS} times at most` };
    // what an action writes is news to who shows it: a person ran it, no page by itself
    const undo = wrote(ctx, ask, isAct);
    let answer: Answered;
    try {
      const { appRuntime, state } = ctx;
      const source = ask[0] === "source" ? await sourceFor(ctx, ask[1], keys) : undefined;
      const asked = [appRuntime, state.get("project"), state.get("grant"), ask, source, agent];
      answer = (await ctx.ask(ACTING, asked)) as Answered;
    } catch (e) {
      answer = { refused: String((e as Error)?.message ?? e) };
    }
    // a file that it was not let write is not its own
    if (undo && "refused" in answer) undo();
    else reads?.asked(ask);
    if (answer.wrote) {
      reads?.wrote(answer.wrote);
      noted(ctx, answer.wrote, isAct);
    }
    if (deed) {
      const text =
        "refused" in answer ? `Refused: ${answer.refused}` : `${DID[deed.does]} ${deed.to}`;
      await log([{ at: Date.now(), level: "act", text: hide(text).slice(0, MAX_LINE) }], 0);
    }
    return answer;
  };
}

/** Starts a run; `schedule`: the one that asks for it; `request`: the one it answers; `awaited`: who
 * asks for its data file waits for it. */
function begin(
  ctx: Ctx,
  file: string,
  input: string | undefined,
  limits: Limits,
  { keys, ...given }: GivenHere,
  {
    schedule,
    request,
    asker,
    awaited,
  }: { schedule?: Kept; request?: ScriptRequest; asker?: Asker; awaited?: boolean } = {},
) {
  const { loader, envelope } = ctx;
  const host = scriptsHost(loader);
  if (host !== "on" || !loader) return failed(host === "off" ? "off" : "none", {});
  const version = inUse(ctx);
  if (!version) return failed(ctx.state.get("built") ? "not-used" : "not-built", {});
  if (!version.files.includes(file)) return failed("no-script", { file });
  settle(ctx);
  ctx.state.put("limits", limits);
  forget(ctx);
  const id = crypto.randomUUID();
  const started = Date.now();
  const agent = (!schedule && envelope.agent) || undefined;
  const makes = request ? undefined : madeBy(file);
  if (makes) input ??= JSON.stringify({ lastRunAt: ctx.state.get("made")[file]?.at ?? null });
  sql(
    ctx,
    "insert into runs (id, file, version, state, started, by, input, scheduled, request, agent) values (?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)",
    id,
    file,
    version.id,
    started,
    (schedule ? schedule.by : envelope.principal) ?? null,
    input ?? null,
    schedule ? 1 : 0,
    request ? asLine(request) : null,
    agent ?? null,
  );
  const log = logger(ctx, id, limits.lines);
  const reads = makes ? new Reads() : undefined;
  let over = false;
  let alone: string | undefined;
  const think = thinking(
    ctx,
    log,
    id,
    asker,
    () => over,
    (why) => {
      alone = why;
    },
    agent,
  );
  const acts = !request && isAction(file);
  const its = runScript({
    loader,
    bundle: `${ID}/${ctx.appRuntime}:${ctx.key}@${version.id}`,
    code: () => textOf(ctx, `${version.id}.js`),
    file,
    ...(input !== undefined && { input }),
    ...(request && { request }),
    ...(makes && { makes: true }),
    time: limits.seconds * 1000,
    given,
    calls: {
      log,
      platform: platform(ctx, log, { ...given, keys }, think, { reads, acts, agent }),
      data: (ask) => {
        if (reads) reads.kept = true;
        return dataOf(ctx).asked(ask);
      },
    },
  });
  const name = nameOf(ctx, id);
  const ended = its.done
    .then(async ({ answer, error, stopped, made }) => {
      over = true;
      let told = error && (await placedError(ctx, version.id, error));
      // data for all is not kept as one made it who may not ask the model, whatever the script did then
      if (makes && alone) told ??= { message: alone };
      if (makes && !stopped)
        told = await keepMade(
          ctx,
          {
            file,
            makes,
            at: started,
            version: version.id,
            ...(reads && { reads }),
            ...(awaited && { awaited }),
            ...(alone && { who: asker?.who }),
          },
          made,
          told,
        );
      // whether it went well or not: it may have changed some
      if (acts) acted(ctx);
      sql(
        ctx,
        "update runs set state = ?, ended = ?, answer = ?, error = ? where id = ?",
        stopped ? "stopped" : told ? "failed" : "ok",
        Date.now(),
        (!told && answer) || null,
        told ? JSON.stringify(told) : null,
        id,
      );
    })
    .catch((e) => console.error(`${ID}: a run's end was not kept:`, e))
    .then(() => {
      running.delete(name);
      const state = details(ctx, id)?.state;
      if (schedule && (state === "ok" || state === "failed")) went(ctx, file, state === "ok", id);
      announce(ctx);
    });
  running.set(name, {
    its,
    ended,
    version: version.id,
    log,
    ...(schedule && { scheduled: file }),
    ...(makes && { makes: file }),
    ...(reads && { reads }),
  });
  announce(ctx);
  return details(ctx, id) as ScriptRunDetails;
}

// ---- the data files ------------------------------------------------------------------------------

/** After a run that failed, how long a page is answered without another try (ms). */
const RETRY = 30_000;

const dataOf = (ctx: Ctx) => instancesOf<typeof server>(ctx).get(dataKey(ctx.key ?? ""));

/** The last of the data being kept, by the instance and the data file. */
const keeping = new Map<string, Promise<unknown>>();

/** `keepNow`, one at a time for a data file: two runs that end together would mix the bytes of one
 * with what is noted of the other. */
async function keepMade(...args: Parameters<typeof keepNow>): Promise<RunError | undefined> {
  const [ctx, { makes }] = args;
  const name = nameOf(ctx, makes);
  const now = (keeping.get(name) ?? Promise.resolve()).then(() => keepNow(...args));
  const settled = now.catch(() => {});
  keeping.set(name, settled);
  try {
    return await now;
  } finally {
    if (keeping.get(name) === settled) keeping.delete(name);
  }
}

/** The script that makes the data file `makes`: the first by name of those in use. */
const makerOf = (ctx: Ctx, makes: string) => inUse(ctx)?.files.find((f) => madeBy(f) === makes);

/** Keeps what a run made of its data file, or that it failed: the data before it stays. Answers why
 * it failed. A run that started before the one whose data is kept changes nothing, nor does one of a
 * script whose data file another one makes. `who`: the one whom it failed for, and nobody else. */
async function keepNow(
  ctx: Ctx,
  run: {
    file: string;
    makes: string;
    at: number;
    version: string;
    reads?: Reads;
    awaited?: boolean;
    who?: string;
  },
  bytes: Uint8Array | undefined,
  failure: RunError | undefined,
): Promise<RunError | undefined> {
  const { file, makes, at, who } = run;
  const first = makerOf(ctx, makes);
  if (first && first !== file) return failure ?? { message: usedFirst(first, makes) };
  const code = await codeOf(ctx, run.version, file);
  const before = () => ctx.state.get("made")[file];
  let error = failure;
  if (!error && bytes && (before()?.at ?? 0) <= at) {
    const kept = await dataOf(ctx).asked(["putBlob", madeKey(makes), bytes]);
    if ("refused" in kept) error = { message: kept.refused };
  }
  const had = before();
  if ((had?.at ?? 0) > at) return error;
  const { message = "", path, line } = error ?? {};
  // changed while it ran: the page that asked for it shows what it read before
  const again = !error && !!run.reads?.old(run.reads.outside);
  const moved = again ? Date.now() : had?.moved;
  // what failed after it read the project's data may go well once those change
  const { apart, ...known } = had ?? {};
  const now: Made = error
    ? {
        ...(run.reads?.kept ? known : had),
        failed: {
          at,
          code,
          message,
          ...(who && { who }),
          ...(path && { path }),
          ...(line && { line }),
        },
      }
    : {
        at,
        bytes: bytes?.length ?? 0,
        code,
        ...(run.reads?.read.length && { reads: run.reads.read }),
        ...(run.reads?.own.length && { writes: run.reads.own }),
        ...(run.reads && !run.reads.kept && { apart: true }),
        ...(run.reads?.old(run.reads.changed) && { stale: Date.now() }),
        ...(moved && { moved }),
      };
  // the bytes of another script that made it before are gone
  const others = Object.entries(ctx.state.get("made")).filter(
    ([other]) => error || madeBy(other) !== makes,
  );
  ctx.state.put("made", { ...Object.fromEntries(others), [file]: now });
  if (error || had?.failed || again)
    ctx.emit(changed(MadeMoved, { project: ctx.state.get("project"), file }));
  // who waits for it has it: told as well, a view of two scripts that read what the other writes would
  // have them run for ever
  if (!error && (!run.awaited || again)) dataMoved(ctx);
  return error;
}

/** The runs that a request of a data file started or waits for, by the instance, the script and its
 * code: one asked for after a save does not wait for the code before it. */
const making = new Map<string, Promise<PageAnswer | undefined>>();

/** Whose request of the page a run answers, for the limits of the model. */
const askerFor = (ctx: Ctx, by: Answering, headers: ScriptRequest["headers"]): Promise<Asker> =>
  askerOf(nameOf(ctx, ""), headers, by.visitor ? undefined : (ctx.envelope.principal ?? ""));

/** Runs the script of a data file; answers why it could not start. `asker`: whose request has it made. */
async function make(
  ctx: Ctx,
  file: string,
  limits: Limits,
  asker: Asker,
): Promise<PageAnswer | undefined> {
  const given = await givenTo(ctx, file, true);
  if ("reason" in given) return told(503, `${given.names}: ${given.reason}`);
  const run = begin(ctx, file, undefined, limits, given, { asker, awaited: true });
  if (isFailed(run)) return told(503, whyNot(ctx, run["~failed"]));
  await running.get(nameOf(ctx, run.id))?.ended;
  return undefined;
}

/** Files of the project changed: the data made from them is old. Answers whether there is any. */
function touched(ctx: Ctx, paths: string[]): boolean {
  const mine = `${ctx.appRuntime}:${ctx.key}/`;
  const lately = written.get(nameOf(ctx, ""));
  const now = Date.now();
  const outside = paths.filter((path) => now > (lately?.get(path) ?? 0));
  // told of: the next change of it is someone else's
  for (const path of paths)
    if (lately?.has(path) && !outside.includes(path))
      lately.set(path, Math.min(lately.get(path) ?? 0, now + TOLD));
  for (const [run, { reads }] of running)
    if (reads && run.startsWith(mine))
      for (const path of paths) {
        reads.changed.add(path);
        if (outside.includes(path)) reads.outside.add(path);
      }
  const made = ctx.state.get("made");
  const reads = (file: string, some: string[]) => {
    const { reads = [], writes = [] } = made[file] ?? {};
    return readsOne(
      reads,
      some.filter((path) => !writes.includes(path)),
    );
  };
  const old = Object.keys(made).filter((file) => reads(file, paths));
  if (!old.length) return false;
  const stale = Date.now();
  ctx.state.put("made", {
    ...made,
    ...Object.fromEntries(
      old.map((file) => [
        file,
        { ...made[file], stale, ...(reads(file, outside) && { moved: stale }) },
      ]),
    ),
  });
  // not for what scripts write themselves, as for the pages
  if (old.some((file) => reads(file, outside))) dataMoved(ctx);
  return true;
}

/** An action ran: the data made from what the project keeps, or from a source, is old. */
function acted(ctx: Ctx): void {
  const mine = `${ctx.appRuntime}:${ctx.key}/`;
  for (const [run, { reads }] of running) if (reads && run.startsWith(mine)) reads.acted = true;
  const made = ctx.state.get("made");
  const old = Object.keys(made).filter((file) => !made[file]?.apart);
  if (!old.length) return;
  const stale = Date.now();
  ctx.state.put("made", {
    ...made,
    ...Object.fromEntries(old.map((file) => [file, { ...made[file], stale, moved: stale }])),
  });
  const project = ctx.state.get("project");
  for (const file of old) ctx.emit(changed(MadeMoved, { project, file }));
  dataMoved(ctx);
}

/** Why a script does not start, as its command says it. */
const whyNot = (ctx: Ctx, { code, data }: { code: string; data: unknown }): string => {
  const errors: Record<string, { description?: string }> = RunScript.errors ?? {};
  const given = { project: ctx.state.get("project").split("/").at(-1), ...(data as object) };
  return (errors[code]?.description ?? code).replace(/\{(\w+)\}/g, (_, name) =>
    String((given as Record<string, unknown>)[name] ?? ""),
  );
};

interface Found {
  makes: string;
  code: string;
  its: Made | undefined;
  bytes: Uint8Array | null;
  old: boolean;
  refused?: PageAnswer;
}
/** What is kept of the data file that the script `file` makes; `asking`: made first, for who asks, when
 * there is none, another code made it, or a file it was made of changed. `refused`: it could not
 * start. Undefined for a script that makes none. */
async function madeNow(
  ctx: Ctx,
  file: string,
  asking: { limits: Limits; asker: Asker } | undefined,
): Promise<Found | undefined> {
  // one that goes on already, by its schedule or by hand
  const mine = `${ctx.appRuntime}:${ctx.key}/`;
  if (asking)
    for (const [run, r] of running) if (r.makes === file && run.startsWith(mine)) await r.ended;
  const version = inUse(ctx);
  const makes = madeBy(file);
  if (!makes || !version || makerOf(ctx, makes) !== file) return undefined;
  const code = await codeOf(ctx, version.id, file);
  const name = `${nameOf(ctx, file)}@${code}`;
  const kept = async (): Promise<Found> => {
    const its = ctx.state.get("made")[file];
    const bytes = its?.at === undefined ? null : await dataOf(ctx).getBlob(madeKey(makes));
    return { makes, code, its, bytes, old: its?.code !== code || !!its.stale };
  };
  let found = await kept();
  if (!asking) return found;
  const { limits, asker } = asking;
  let refused: PageAnswer | undefined;
  const done = () => {
    const { failed, stale = 0 } = found.its ?? {};
    const mine = !failed?.who || failed.who === asker.who;
    const failedNow = failed?.code === code && failed.at > stale && Date.now() - failed.at < RETRY;
    return (!!found.bytes && !found.old) || (failedNow && mine);
  };
  // a run that was joined may have failed for another alone: then it is made again, for this one at
  // last, unless it is there when the turn comes
  for (let tries = 0; tries < 3 && !done(); tries++) {
    const joined = tries < 2 ? making.get(name) : undefined;
    const now =
      joined ??
      inTurn(waits(ctx), async () => {
        found = await kept();
        return done() ? undefined : make(ctx, file, limits, asker);
      });
    making.set(name, now);
    refused = await now.finally(() => {
      if (making.get(name) === now) making.delete(name);
    });
    found = await kept();
    if (!joined || !found.its?.failed?.who) break;
  }
  return { ...found, ...(refused && { refused }) };
}

/** Why the data of a script that failed was not made, and where. */
const failureOf = (its: Made | undefined): string => {
  const { message = "It was not made", path, line } = its?.failed ?? {};
  return `${message}${path ? `\n${path}${line ? `:${line}` : ""}` : ""}`;
};

/** Why what is kept is not made anew: its script could not start, or failed. */
const whyOld = ({ refused, its }: Found): string | undefined =>
  refused ? new TextDecoder().decode(refused.body) : its?.failed && failureOf(its);

/** The data file that the script `file` makes: as it was made last by the code in use, of the files
 * as they are, else made now. When that fails, the data before it, which says so (`x-data: failed`). */
async function load(
  ctx: Ctx,
  file: string,
  by: Answering,
  headers: ScriptRequest["headers"],
): Promise<Told> {
  const asker = await askerFor(ctx, by, headers);
  const found = await madeNow(ctx, file, { limits: by.limits, asker });
  if (!found) {
    if (inUse(ctx)) return { status: 404, headers: [] };
    // the project was never built: whoever asks can have that done
    const code = ctx.state.get("built") ? "not-used" : "not-built";
    const { headers, ...answer } = told(503, whyNot(ctx, { code, data: { file } }));
    return { ...answer, headers: [...headers, ["x-why", code]] };
  }
  const { makes, its, bytes, refused } = found;
  if (!bytes) return refused ?? told(500, failureOf(its));
  const at = its?.at ?? 0;
  const why = whyOld(found);
  return {
    status: 200,
    headers: [
      ["content-type", typeOf(makes)],
      ["last-modified", new Date(at).toUTCString()],
      ["x-made", String(at)],
      // its code alone: a file that changed while it was made is told as a change
      ["x-data", refused || its?.failed || its?.code !== found.code ? "failed" : "ok"],
      ...(why !== undefined && !by.visitor
        ? [["x-failed", encodeURIComponent(why)] as [string, string]]
        : []),
    ],
    body: bytes,
  };
}

/** The same for another fragment. */
async function made(
  ctx: Ctx,
  file: string,
  limits: Limits | null,
): Promise<MadeFile | { refused: string }> {
  const member = ctx.envelope.principal ?? "";
  const asking = limits ? { limits, asker: await askerOf(nameOf(ctx, ""), [], member) } : undefined;
  const found = await madeNow(ctx, file, asking);
  if (!found) {
    const { files } = inUse(ctx) ?? {};
    const code = files ? "no-script" : ctx.state.get("built") ? "not-used" : "not-built";
    return { refused: whyNot(ctx, { code, data: { file } }) };
  }
  const { its, bytes, old } = found;
  const why = whyOld(found);
  if (!bytes) return { refused: why ?? "The script has not run yet: run it to make its data" };
  return { at: its?.at ?? 0, bytes, old, ...(why !== undefined && { failed: why }) };
}

// ---- the schedules -------------------------------------------------------------------------------

/** Keeps the schedules, and sets the alarm to the first that is due. */
function plan(ctx: Ctx, schedules: Kept[]): void {
  const left = waiting(ctx).filter(({ file }) => !schedules.some((s) => s.on && s.file === file));
  for (const { id } of left) dropWaiting(ctx, id);
  // the run that waited never was: the last one is still the one before it
  const kept = schedules.map(({ last, ...s }) => {
    const run = left.find(({ file }) => file === s.file);
    const its = run ? (JSON.parse(run.input).lastRunAt ?? undefined) : last;
    return { ...s, ...(its !== undefined && { last: its }) };
  });
  ctx.state.put("schedules", kept);
  settleWaiting(ctx);
  const next = schedules.flatMap((s) => (s.on && s.next ? [s.next] : []));
  if (next.length) ctx.alarm.set(Math.min(...next));
  else ctx.alarm.delete();
}

/** `schedule` as it goes on from now: when it runs next, or why it can't. */
function onward(ctx: Ctx, { next: due, problem: _, ...schedule }: Kept): Kept {
  try {
    const now = Date.now();
    const least = ctx.state.get("limits").minutes * 60_000;
    // the times that come sooner after its last run than the setting lets them are passed over
    const from = least > 60_000 && schedule.last ? Math.max(now, schedule.last + least - 1) : now;
    const next = nextRun(schedule, from, due);
    return { ...schedule, ...(schedule.on && { next }) };
  } catch (e) {
    return { ...schedule, problem: (e as Error).message };
  }
}

/** A scheduled run went well or not: who turned it on hears of the first that did not. */
function went(ctx: Ctx, file: string, well: boolean, run?: string): void {
  const schedules = ctx.state.get("schedules");
  const its = schedules.find((s) => s.file === file);
  if (!its || (well ? !its.failing : its.told)) return;
  const { failing: _, told: __, ...rest } = its;
  const now = well ? rest : { ...its, failing: true };
  ctx.state.put(
    "schedules",
    schedules.map((s) => (s === its ? now : s)),
  );
  ctx.emit(
    changed(ScheduleFailing, {
      project: ctx.state.get("project"),
      file,
      ...(its.by && { by: its.by }),
      ...(run && { run }),
      failing: !well,
    }),
  );
}

/** The scheduled runs that wait for a secret, one a schedule at most. */
const waiting = (ctx: Ctx) =>
  sql(ctx, "select id, file, input from runs where state = 'waiting'") as {
    id: string;
    file: string;
    input: string;
  }[];

function dropWaiting(ctx: Ctx, run: string): void {
  sql(ctx, "delete from log where run = ?", run);
  sql(ctx, "delete from runs where id = ? and state = 'waiting'", run);
}

/** The owner, told that runs wait, hears it once none does any more. */
function settleWaiting(ctx: Ctx): void {
  if (!ctx.state.get("toldWaiting") || waiting(ctx).length) return;
  ctx.state.put("toldWaiting", false);
  ctx.emit(changed(RunsWait, { project: ctx.state.get("project"), waiting: false }));
}

/** Tells the runtime of the runs that wait, until it told the owner. */
function tellWaiting(ctx: Ctx): void {
  if (waiting(ctx).length && !ctx.state.get("toldWaiting"))
    ctx.emit(changed(RunsWait, { project: ctx.state.get("project"), waiting: true }));
}

/** Keeps the run of `schedule` that a locked secret holds back. */
function wait(ctx: Ctx, schedule: Kept, input: string, names: string, reason: string): void {
  if (waiting(ctx).some(({ file }) => file === schedule.file)) return;
  const id = crypto.randomUUID();
  const now = Date.now();
  sql(
    ctx,
    "insert into runs (id, file, version, state, started, by, input, scheduled) values (?, ?, ?, 'waiting', ?, ?, ?, 1)",
    ...[id, schedule.file, inUse(ctx)?.id ?? "", now, schedule.by ?? null, input],
  );
  const text = `It waits for a secret, ${names}: ${reason}`;
  sql(ctx, "insert into log values (?, 0, ?, 'warn', ?)", id, now, text);
}

/** Starts a scheduled run, or keeps it waiting for its secret; answers the run that started. */
async function go(ctx: Ctx, schedule: Kept, input: string): Promise<string | undefined> {
  const { file } = schedule;
  const given = await givenTo(ctx, file, true);
  if ("reason" in given) return void wait(ctx, schedule, input, given.names, given.reason);
  // what was asked before now may have changed it: paused, or gone on already
  const its = ctx.state.get("schedules").find((s) => s.file === file && s.on);
  if (!its || itsRun(ctx, file)) return undefined;
  // it goes on for the one that waited, with what that one was given: the time of the last that ran
  const waited = waiting(ctx).find((run) => run.file === file);
  if (waited) dropWaiting(ctx, waited.id);
  const run = begin(ctx, file, waited?.input ?? input, ctx.state.get("limits"), given, {
    schedule: its,
  });
  if (!isFailed(run)) return run.id;
  went(ctx, file, false);
  return undefined;
}

/** Tells the runtime which runs it is to wait for, and what waits for the owner. */
function gone(ctx: Ctx, started: (string | undefined)[]): string[] {
  const runs = started.filter((run) => run !== undefined);
  if (runs.length) ctx.emit(changed(ScheduleRan, { project: ctx.state.get("project"), runs }));
  settleWaiting(ctx);
  tellWaiting(ctx);
  announce(ctx);
  return runs;
}

/** Starts the runs that wait, if the vault gives their secrets. `quick`: now, or not at all. */
async function resume(ctx: Ctx, quick: boolean) {
  const started: (string | undefined)[] = [];
  let locked: string | undefined;
  for (const { file, input } of waiting(ctx)) {
    const schedule = ctx.state.get("schedules").find((s) => s.file === file);
    if (!schedule) continue;
    // one question to the person for all of them
    const given = locked === undefined ? await givenTo(ctx, file, quick) : undefined;
    if (given && "reason" in given) locked = given.reason;
    else if (given) started.push(await go(ctx, schedule, input));
  }
  return { runs: gone(ctx, started), ...(locked !== undefined && { locked }) };
}

/** The scheduled run of `file` that goes on now. */
const itsRun = (ctx: Ctx, file: string) =>
  [...running].find(
    ([name, r]) => r.scheduled === file && name.startsWith(`${ctx.appRuntime}:${ctx.key}/`),
  )?.[1];

const shownSchedule = ({ by: _, told: __, ...schedule }: Kept): Schedule => schedule;

/** Runs what is due. The next times are kept before anything runs, so ending the host in the middle
 * of a run loses none; those missed while it was off run once. */
async function ring(ctx: Ctx): Promise<void> {
  const now = Date.now();
  const all = ctx.state.get("schedules");
  const due = all.filter((s) => s.on && s.next && s.next <= now);
  const goes = new Set(due.filter(({ file }) => !itsRun(ctx, file)).map((s) => s.file));
  // also with nothing due: the alarm that came is over
  plan(
    ctx,
    all.map((s) =>
      due.includes(s) ? onward(ctx, { ...s, ...(goes.has(s.file) && { last: now }) }) : s,
    ),
  );
  const started: Promise<string | undefined>[] = [];
  for (const schedule of due) {
    const { file, last } = schedule;
    const still = itsRun(ctx, file);
    if (still) {
      const text = "Its schedule came again while it was still running: skipped";
      void still.log([{ at: now, level: "warn", text }], 0);
      continue;
    }
    const input = JSON.stringify({ lastRunAt: last ?? null });
    // one that can't start stops no other
    const failed = (e: unknown) => {
      console.error(`${ID}: a scheduled run did not start:`, e);
      return void went(ctx, file, false);
    };
    started.push(go(ctx, schedule, input).catch(failed));
  }
  if (started.length) gone(ctx, await Promise.all(started));
}

// ---- the page ------------------------------------------------------------------------------------

/** "GET /notes?page=2" */
function asLine({ method, url }: ScriptRequest): string {
  const { pathname, search } = new URL(url);
  return `${method} ${pathname}${search}`.slice(0, 1000);
}

/** An answer that says why there is none. */
type Told = PageAnswer & { told?: true };
const told = (status: number, text: string): Told => ({
  told: true,
  status,
  headers: [["content-type", "text/plain; charset=utf-8"]],
  body: new TextEncoder().encode(text),
});

/** The answer as who asks may have it: a visitor is not told of the scripts. */
function shownTo({ visitor }: Answering, { told: why, ...answer }: Told): PageAnswer {
  if (!why || !visitor) return answer;
  const { told: _, ...plain } = told(
    answer.status,
    answer.status === 503
      ? "This page can't answer now: try again later"
      : "This page could not be shown",
  );
  return plain;
}

/** The requests that wait for one of `AT_A_TIME` to be answered, by the instance's name: a host may
 * let an instance run only so many Workers at once. */
const queues = new Map<string, { now: number; waiting: (() => void)[] }>();
const waits = ({ appRuntime, key }: Ctx) => `${appRuntime}:${key}`;
/** Whether more visitors ask than are answered in time. */
const crowded = (ctx: Ctx, { visitor }: Answering) =>
  !!visitor && (queues.get(waits(ctx))?.waiting.length ?? 0) >= MAX_WAITING;

async function inTurn<T>(name: string, answer: () => Promise<T>): Promise<T> {
  const queue = queues.get(name) ?? { now: 0, waiting: [] };
  queues.set(name, queue);
  if (queue.now < AT_A_TIME) queue.now++;
  else await new Promise<void>((go) => queue.waiting.push(go));
  try {
    return await answer();
  } finally {
    // its place goes to the next one
    const next = queue.waiting.shift();
    if (next) next();
    else if (--queue.now === 0) queues.delete(name);
  }
}

/** Runs the page's script on a request. Why it failed is told: who asks may read the script. */
async function answer(ctx: Ctx, request: ScriptRequest, by: Answering): Promise<PageAnswer> {
  const given = await givenTo(ctx, by.file, true);
  if ("reason" in given) return told(503, `${given.names}: ${given.reason}`);
  const asker = await askerFor(ctx, by, request.headers);
  const run = begin(ctx, by.file, undefined, by.limits, given, { request, asker });
  if (isFailed(run)) return told(503, whyNot(ctx, run["~failed"]));
  const now = running.get(nameOf(ctx, run.id));
  const outcome = await now?.its.done;
  if (outcome?.response) return outcome.response;
  await now?.ended;
  const { error, state } = details(ctx, run.id) ?? {};
  if (!error) return told(503, state ?? "");
  const { path, line, message } = error;
  return told(500, `${message}${path ? `\n${path}${line ? `:${line}` : ""}` : ""}`);
}

/** What the runtime answers an alarm: the schedules as the manifest has them now, and the limits
 * of the runs. */
export interface Followed {
  triggers: Trigger[];
  limits: Limits;
}

/** Where the projects are whose folders were moved, as a runtime's export has it. */
interface MovedExport {
  moved: Record<string, string>;
}

/** Whether the project of instance `key` has anything: a version, a run, what somebody gave it, what
 * a script wrote. */
async function holds(ctx: Ctx, key: string): Promise<boolean> {
  const all = instancesOf<typeof server>(ctx);
  if (await all.get(key).used()) return true;
  const data = all.get(dataKey(key));
  return (await data.tables()).length > 0 || (await data.blobs("")).length > 0;
}

/** The version in use, to run elsewhere. */
async function bundleOf(ctx: Ctx): Promise<ScriptsBundle | null> {
  const version = inUse(ctx);
  if (!version) return null;
  const { id, files } = version;
  const [code = "", map = ""] = await Promise.all(
    ["js", "js.map"].map((kind) => textOf(ctx, `${id}.${kind}`)),
  );
  const notes = JSON.stringify(await notesOf(ctx, id));
  const scheduled = ctx.state.get("schedules").flatMap((s) => (s.on ? [s.file] : []));
  const newest = id === ctx.state.get("built");
  return { version: { ...shownVersion(ctx, version), files }, newest, code, map, notes, scheduled };
}

const methods = {
  /** The main instance's: a request of the preview to the page of the project it names. The runtime
   * let through a caller who may read that project and the script. */
  fetch: async (ctx, forwarded: ForwardedRequest): Promise<ForwardedResponse> => {
    const asked = pageRequest(forwarded);
    // no agent runs a script unseen (statewalker/statewalker-root#1153)
    if (!asked || ctx.key !== undefined || ctx.envelope.agent !== undefined) return { status: 404 };
    const { project, file, ...request } = asked;
    const its = pathIn(project, file);
    if (!its) return { status: 404 };
    const by = (await ctx.ask(ANSWERING, [ctx.appRuntime, project, its])) as Answering | null;
    if (!by) return { status: 404 };
    if ((request.body?.length ?? 0) > MAX_BODY) return { status: 413 };
    const scripts = instancesOf<typeof server>(ctx).get(await keyAt(ctx, project));
    if (!by.makes) return pageAnswer(await scripts.answer(request, by));
    if (request.method !== "GET" && request.method !== "HEAD") return { status: 405 };
    return pageAnswer(await scripts.load(by, request.headers));
  },
  answer: async (ctx, asked, by) =>
    shownTo(
      by,
      crowded(ctx, by)
        ? told(503, "Too many requests wait")
        : await inTurn(waits(ctx), () => answer(ctx, asked, by)),
    ),

  load: async (ctx, by, headers) => shownTo(by, await load(ctx, by.file, by, headers)),
  made: (ctx, file, limits) => made(ctx, file, limits),
  touched: async (ctx, paths) => touched(ctx, paths),
  notMade: async (ctx) => {
    const version = inUse(ctx);
    if (!version) return [];
    const failing = Object.entries(ctx.state.get("made")).filter(([, { failed }]) => failed);
    if (!failing.length) return [];
    const { codes } = await notesOf(ctx, version.id);
    return failing.flatMap(([file, { failed }]) => {
      // another code since: it was not tried yet
      if (!failed || (codes[file] ?? version.id) !== failed.code) return [];
      const { message, path, line } = failed;
      return [{ file, message, ...(path && { path }), ...(line && { line }) }];
    });
  },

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
  asked: async (ctx, [name, ...args]): Promise<Answered> => {
    try {
      return {
        value: await (Object.hasOwn(ASKED, name) ? ASKED[name] : undefined)?.(ctx, ...args),
      };
    } catch (e) {
      return { refused: String((e as Error)?.message ?? e) };
    }
  },

  /** The main instance's: erases all that the project at `uri` keeps. */
  eraseAll: async (ctx, uri: string): Promise<void> => {
    const key = await leave(ctx, uri);
    // its runs would write in what is erased
    await instancesOf<typeof server>(ctx).get(key).stopAll();
    await ctx.instances.delete(dataKey(key));
    await ctx.instances.delete(key);
  },
  /** The main instance's: erases a data instance. */
  eraseOf: async ({ instances }, key: string): Promise<void> => {
    if (isDataKey(key)) await instances.delete(key);
  },

  tablesOf: (ctx): Promise<DataExport> => exported(ctx, toBase64, true),
  /** The main instance's: copies a project's data to one that keeps none. */
  copyOf: async (ctx, from: string, to: string): Promise<void> => {
    const all = instancesOf<typeof server>(ctx);
    const source = all.get(dataKey(await keyAt(ctx, from)));
    const target = all.get(dataKey(await keyAt(ctx, to)));
    await target.import(await source.tablesOf());
    // one at a time: they may be large
    for (const { key } of await source.blobs("")) {
      const bytes = await source.getBlob(key);
      if (bytes) await target.asked(["putBlob", key, bytes]);
    }
  },

  /** The main instance's: the key of the instance of the project whose folder is `uri` now. */
  keyOf: (ctx, uri: string) => {
    know(ctx, uri);
    return keyAt(ctx, uri);
  },
  /** The main instance's: folders were moved, and `projects` are in them now, by where they were. */
  moved: (ctx, folders: FileMove[], projects: FileMove[]): Promise<void> =>
    follow(ctx, folders, projects, (key) => holds(ctx, key)),
  /** Whether it has a version, a run, a variable, a data source, a grant or a schedule that is on. */
  used: (ctx): boolean => {
    const { folder, commands, ai } = ctx.state.get("grant");
    return (
      ctx.state.get("versions").length > 0 ||
      ctx.state.get("variables").length > 0 ||
      Object.keys(ctx.state.get("sources")).length > 0 ||
      ctx.state.get("schedules").some((s) => s.on) ||
      folder !== undefined ||
      commands.length > 0 ||
      ai !== undefined ||
      sql(ctx, "select 1 from runs limit 1").length > 0
    );
  },

  // the runtime's export and import: the data, and where it belongs; versions are built anew, runs
  // stay behind
  export: async (ctx): Promise<DataExport | MovedExport | null> => {
    if (isDataKey(ctx.key)) return exported(ctx, toBase64);
    const moved = ctx.state.get("moved");
    return ctx.key === undefined && Object.keys(moved).length ? { moved } : null;
  },
  import: async (ctx, data: DataExport | MovedExport | null): Promise<void> => {
    if (!data) return;
    if ("moved" in data) {
      if (ctx.key !== undefined) return;
      ctx.state.put("moved", data.moved);
      ctx.state.put("known", Object.keys(data.moved));
    } else if (isDataKey(ctx.key)) await imported(ctx, data, fromBase64);
  },

  stopAll: async (ctx): Promise<void> => {
    plan(ctx, []);
    const mine = `${ctx.appRuntime}:${ctx.key}/`;
    const its = [...running].filter(([name]) => name.startsWith(mine)).map(([, r]) => r);
    for (const run of its) run.its.stop();
    await Promise.all(its.map((run) => run.ended));
  },

  take: (ctx) => bundleOf(ctx),
  portable: async (ctx) => {
    const bundle = await bundleOf(ctx);
    if (!bundle) return null;
    const variables = ctx.state.get("variables");
    return {
      ...bundle,
      variables: Object.fromEntries(
        variables.flatMap((v) => ("value" in v ? [[v.name, v.value]] : [])),
      ),
      secrets: variables.flatMap((v) => ("value" in v ? [] : [v.name])),
      sources: ctx.state.get("sources"),
      commands: ctx.state.get("grant").commands,
      ai: ctx.state.get("grant").ai !== undefined,
      made: ctx.state.get("made"),
    };
  },
  install: async (ctx, uri, bundle, now, by) => {
    if (!bundle) {
      ctx.state.put("inUse", "");
      methods.follow(ctx, uri, { ...now, triggers: [] });
      return announce(ctx, "");
    }
    const { version, code, map, notes, scheduled } = bundle;
    const { used: _, ...its } = version;
    const { id } = its;
    ctx.state.put("project", uri);
    const storage = await ctx.files(VERSIONS);
    await writeBytes(storage, `${id}.json`, notes);
    await writeBytes(storage, `${id}.js`, code);
    await writeBytes(storage, `${id}.js.map`, map);
    ctx.state.put("built", id);
    ctx.state.put("inUse", id);
    await keep(ctx, [its, ...ctx.state.get("versions").filter((v) => v.id !== id)]);
    methods.follow(ctx, uri, now);
    const choices = { ...ctx.state.get("choices") };
    const schedules = ctx.state.get("schedules").map((s) => {
      const on = choices[s.file] ?? scheduled?.includes(s.file);
      if (on === undefined) return s;
      choices[s.file] = on;
      return on === s.on ? s : onward(ctx, { ...(by && { by }), ...s, on });
    });
    ctx.state.put("choices", choices);
    plan(ctx, schedules);
    announce(ctx, id);
  },

  build: async (ctx, uri, files, scripts, deploy) => {
    const { state } = ctx;
    const bundled = await bundleScripts(lentFiles(ctx.ask, files), scripts, state.get("pins"));
    const { built, problems } = bundled;
    if (!built) return { problems };
    const { code, map, pins, words, codes } = built;
    const id = await hashOf(code);
    state.put("project", uri);
    state.put("pins", pins);
    const storage = await ctx.files(VERSIONS);
    await writeBytes(storage, `${id}.json`, JSON.stringify({ words, codes }));
    // the same again: an earlier version that a person put in use stays
    if (id === state.get("built")) return { version: id, problems };
    await writeBytes(storage, `${id}.js`, code);
    await writeBytes(storage, `${id}.js.map`, map);
    const all = [
      { id, at: Date.now(), files: scripts },
      ...state.get("versions").filter((v) => v.id !== id),
    ];
    state.put("built", id);
    if (deploy === "save") state.put("inUse", id);
    await keep(ctx, all);
    announce(ctx, deploy === "save" ? id : undefined);
    return { version: id, problems };
  },

  follow: (ctx, uri, { triggers, limits }): void => {
    const moved = ctx.state.get("project") !== uri;
    ctx.state.put("project", uri);
    ctx.state.put("limits", limits);
    // a runtime that wakes, its owner there perhaps
    tellWaiting(ctx);
    const all = ctx.state.get("schedules");
    const now = triggers.map((t): Kept => {
      const had = all.find((s) => s.file === t.file);
      if (had?.every === t.every && had.timeZone === t.timeZone) return had;
      // who wrote the manifest may be an agent: its new times wait for a person, as a new one does
      const { next: _, timeZone: __, ...rest } = had ?? {};
      return onward(ctx, { ...rest, ...t, on: false });
    });
    const same = JSON.stringify(now) === JSON.stringify(all);
    if (same && !moved) return;
    if (!same) plan(ctx, now);
    announce(ctx);
  },

  told: (ctx, file): void =>
    ctx.state.put(
      "schedules",
      ctx.state.get("schedules").map((s) => (s.file === file ? { ...s, told: true } : s)),
    ),

  turn: (ctx, file, on) => {
    const all = ctx.state.get("schedules");
    const had = all.find((s) => s.file === file);
    if (!had) return failed("no-schedule", { file });
    const { by: _, next: __, failing: ___, told: ____, ...rest } = had;
    const by = ctx.envelope.principal;
    const its = had.on === on ? had : onward(ctx, { ...rest, on, ...(on && by && { by }) });
    ctx.state.put("choices", { ...ctx.state.get("choices"), [file]: on });
    plan(
      ctx,
      all.map((s) => (s === had ? its : s)),
    );
    announce(ctx);
    return shownSchedule(its);
  },

  /** A schedule is due: the host calls it, asleep or not. */
  alarm: async (ctx): Promise<void> => {
    const project = ctx.state.get("project");
    try {
      const now = (await ctx.ask(FOLLOWED, [ctx.appRuntime, project, ctx.key])) as Followed;
      methods.follow(ctx, project, now);
    } catch (e) {
      console.error(`${ID}: the schedules of ${project} are those last known:`, e);
    }
    await ring(ctx);
  },

  toldWaiting: (ctx): void => ctx.state.put("toldWaiting", true),
  resumeNow: (ctx) => resume(ctx, true),
  resume: (ctx) => resume(ctx, false),

  variables: (ctx) =>
    ctx.state
      .get("variables")
      .map((v) => ("value" in v ? { ...v, secret: false } : { name: v.name, secret: true })),

  setVariable: (ctx, { name, secret, value = "" }) => {
    const others = ctx.state.get("variables").filter((v) => v.name !== name);
    if (others.length >= MAX_VARIABLES) return false;
    const its: KeptVariable = secret ? { name, secret: true } : { name, value };
    ctx.state.put(
      "variables",
      [...others, its].sort((a, b) => (a.name < b.name ? -1 : 1)),
    );
    announce(ctx);
    return true;
  },

  removeVariable: (ctx, name): void => {
    ctx.state.put(
      "variables",
      ctx.state.get("variables").filter((v) => v.name !== name),
    );
    announce(ctx);
  },

  sources: (ctx) => ctx.state.get("sources"),
  setSource: (ctx, name, to) => {
    const { [name]: _, ...others } = ctx.state.get("sources");
    if (to && Object.keys(others).length >= MAX_SOURCES) return false;
    ctx.state.put("sources", to ? { ...others, [name]: to } : others);
    announce(ctx);
    return true;
  },
  grant: (ctx) => ctx.state.get("grant"),
  aiUsed: (ctx) => aiUsed(ctx),
  setGrant: (ctx, grant): void => {
    ctx.state.put("grant", grant);
    announce(ctx);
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

  versions: (ctx) => ctx.state.get("versions").map((v) => shownVersion(ctx, v)),

  use: (ctx, version) => {
    const all = ctx.state.get("versions");
    const wanted = version === undefined ? all[0] : all.find((v) => v.id === version);
    if (!wanted) return failed("no-version", { version: version ?? "" });
    if (wanted.id !== ctx.state.get("inUse")) {
      ctx.state.put("inUse", wanted.id);
      announce(ctx, wanted.id);
    }
    return shownVersion(ctx, wanted);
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
      waits: !version && ctx.state.get("versions").length > 0,
      schedules: ctx.state.get("schedules").map(shownSchedule),
      last: Object.fromEntries(last.map((run) => [run.file, run])),
      made: Object.fromEntries(
        Object.entries(ctx.state.get("made")).map(([file, { at, bytes, failed, moved }]) => [
          file,
          {
            ...(at !== undefined && { at, bytes }),
            failed: !!failed,
            ...(moved !== undefined && { moved }),
          },
        ]),
      ),
    };
  },

  start: async (ctx, file, input, limits) => {
    const given = await givenTo(ctx, file, false);
    if ("reason" in given) return failed("locked", given);
    return begin(ctx, file, input, limits, given);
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
    sql(ctx, "update runs set state = 'stopped' where id = ? and state = 'waiting'", run);
    settleWaiting(ctx);
    await now?.ended;
    return details(ctx, run);
  },
} satisfies ServerOf<ProjectScripts & ProjectData & DataCalls & BuildApi & PageCalls, typeof state>;

export const server = defineServer({ ...stateServer, ...methods }, { state });
