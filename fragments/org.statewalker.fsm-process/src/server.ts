// The FSM process fragment's server half: the engine of this app runtime, in the fragment's
// instance (one per app runtime, ADR fsm-process-engine-as-fragment point 2; engine.ts). Only the
// app runtime calls it, so the caller it names (`who`) is the one the runtime authorized; the
// policy grants by that caller's level (point 5). What the views show comes from the engine's own
// projection (`readRun`, `readRuns`, `openRequests`, statewalker-root#784). An act returns once
// what it changed is written, so the views read again see it: its adapter (link.ts) announces
// `RunsChanged` after it, and the alarm announces what a timer moved.

import {
  changed,
  defineServer,
  type Principal,
  type Remote,
  type ServerOf,
} from "@statewalker/core.sdk";
import {
  type ActorApi,
  type AnswerWrite,
  applyDebuggerEffect,
  bindActor,
  bundleRun,
  type DebuggerPanel,
  type DebuggerTarget,
  debuggerAction,
  ENGINE_API_METHODS,
  evaluateCel,
  formatRunFolderUri,
  type HistoryEntry,
  isRunId,
  loadBundle,
  openRequests,
  parametersFrom,
  type RestartRequest,
  type RunControlState,
  type RunInfo,
  readBundleFiles,
  readDebugger,
  readRun,
  readRuns,
  readTimeline,
  restartFromBundle,
  resumeRunning,
  runFolder,
  runIndexPath,
  startForm,
  webrunVcs,
} from "@statewalker/fsm.process";
import { answerStep, useAgents } from "./agents.js";
import {
  type AddressedRequest,
  type AgentStepAnswer,
  type AskedQuestion,
  type DebugControl,
  type DebuggerPanelRead,
  type EngineApi,
  type Evaluated,
  type Evaluation,
  type FilesArchive,
  type JobLog,
  type LibraryProcess,
  type RunFixture,
  type RunJob,
  type RunListEntry,
  RunsChanged,
  type RunView,
  type StagedUpload,
  type UploadedFile,
  type Waiting,
} from "./api.js";
import { type RunDefinition, runOf } from "./debug-model.js";
import type { Run } from "./debug-run.js";
import { type EngineHost, engineOf, HOST, type LibrarySet, useLibrary } from "./engine.js";
import { addressedTo, grants, type Level } from "./grants.js";
import { historyOf, namedIn, stampTime } from "./history.js";
import { LIBRARIES } from "./library/index.js";
import {
  all,
  debuggerApi,
  eachRun,
  fromWire,
  inOwnInstance,
  mainInstance,
  placeRun,
  type RunMethods,
  restartRun,
  runInstance,
  toWire,
  WIRED_METHODS,
  type WireCopy,
  wire,
} from "./runs.js";
import { type FsmContext, state } from "./stored.js";

/** The open requests already told to their addressees, in its stored state: each told once,
 * whenever the runtime half first hears of it (an act, or this instance's alarm). */
const toldKey = (q: AddressedRequest) => `${q.run}/${q.instance}/${q.key}/${q.visit}`;

const runJob = (ctx: FsmContext, r: RunInfo, requests = 0): RunJob => {
  const agent = ctx.state.map("job-agent").get(r.run);
  return {
    run: r.run,
    process: r.process,
    owner: r.owner.id,
    status: r.status,
    ...(r.startedAt !== undefined ? { startedAt: r.startedAt } : {}),
    ...(r.endedAt !== undefined ? { endedAt: r.endedAt } : {}),
    ...(agent ? { agent } : {}),
    ...(r.live && requests > 0 ? { waitsOn: "request" as const } : {}),
  };
};

/** How many open requests live run `r` has (the runtime's own read: who may see the run is the
 * caller's read of it). */
const openCount = async (api: ActorApi, r: RunInfo) =>
  r.live ? (await openRequests(api, r.run).catch(() => [])).length : 0;

/** A history entry as one line, as the debugger's History panel shows it: its type, its
 * instance, and its event or state. */
export const logLine = (e: HistoryEntry) => {
  const x = e as { event?: string; state?: string };
  return `${e.type} ${e.instance} ${x.event ?? x.state ?? ""}`.trim();
};

/** How many members of a group the run tree shows at a time, and the timeline's tracks. */
const GROUP_PAGE = 50;
const MAX_TRACKS = 20;

/** Every history entry of `run`, read in pages. */
async function allEntries(api: ActorApi, run: string): Promise<HistoryEntry[]> {
  const entries: HistoryEntry[] = [];
  for (let at: string | undefined; ; ) {
    const page = await api.history(run, { ...(at ? { since: at } : {}), limit: 500 });
    entries.push(...page.entries);
    if (!page.next || page.entries.length === 0) break;
    at = page.next;
  }
  return entries;
}

/** A live act of the debugger on its run (#483): Run control, a forced event, the breakpoints. */
/** The debugger is an owner's (`run.debug`, `run.control`: admin): refused to any other level. */
function needDebug(who: Principal) {
  if (!grants(who.level as Level, "run.debug", who.user))
    throw new Error(`${who.user} may not debug: run.debug is an owner's`);
}

const keyOf = (who: Principal, target: DebuggerTarget) =>
  `${who.user}|${"run" in target ? `run:${target.run}` : `process:${target.process}`}`;

/** The member's debugger of `target`, its Debug session attached (or attached again: the session
 * went with an earlier instance). */
async function debuggerOf(host: EngineHost, api: ActorApi, who: Principal, target: DebuggerTarget) {
  const key = keyOf(who, target);
  let state = host.debuggers.get(key);
  if (!state) {
    state = { shared: { expanded: new Map(), results: [], started: null }, charts: new Map() };
    host.debuggers.set(key, state);
  }
  if ("run" in target) {
    if (state.session) await api.session(state.session).catch(() => delete state.session);
    state.session ??= (await api.attach(target.run)).id;
  }
  return state;
}

/** The library as the views show it: each process the caller may start, its parameters and the
 * required ones (the Start form's drafts). */
async function library(api: ActorApi, set: LibrarySet): Promise<LibraryProcess[]> {
  const processes: LibraryProcess[] = [];
  // the set's processes only (a store that ran another set has its bundles too), each at the
  // definition the set holds
  const ours = new Map(LIBRARIES[set].BUNDLES.map((b) => [b.manifest.name, b.manifest.hash]));
  for (const entry of await api.processes()) {
    const hash = ours.get(entry.name);
    if (!hash || !entry.hashes.includes(hash)) continue;
    const def = await api.definition(hash).catch(() => undefined);
    if (!def) continue;
    processes.push({
      name: entry.name,
      hash,
      hashes: entry.hashes,
      version: def.version,
      description: def.description,
      parameters: Object.keys(def.parameters?.properties ?? {}),
      required: def.parameters?.required ?? [],
      properties: (def.parameters?.properties ?? {}) as LibraryProcess["properties"],
    });
  }
  return processes.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** An answer as the engine takes it: an approval's `true`/`false` is its decision; an object is
 * the answer's value; anything else is the value of a one-field answer (`answer`). */
const accept = (kind: string, value: unknown): AnswerWrite => ({
  action: "accept",
  value:
    kind === "approval" && typeof value === "boolean"
      ? { decision: value ? "approve" : "reject" }
      : value && typeof value === "object"
        ? (value as Record<string, unknown>)
        : { answer: value },
});

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** A run or scenario id: letters, digits, `_` and `-`. */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const HASH_PATTERN = /^[0-9a-f]{64}$/;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/** The bytes of base64 text; refuses anything else. */
function decode(base64: string, what: string): Uint8Array {
  if (typeof base64 !== "string" || base64.length % 4 !== 0 || !BASE64_PATTERN.test(base64))
    throw new RangeError(`${what} is not base64`);
  return bytesOf(base64);
}

/** A path inside a bundle: relative, its segments neither empty nor `.` / `..`. */
const isBundlePath = (path: string) =>
  path.split("/").every((p) => p !== "" && p !== "." && p !== "..");

/**
 * A fixture checked whole, decoded: ids well formed and none taken (`exists`), each bundle's path
 * inside it and its content the bundle its hash names (the engine's `loadBundle`), every byte
 * field base64. Throws before anything is written.
 */
async function checkFixture(fixture: RunFixture, exists: (id: string) => Promise<boolean>) {
  const ids = [fixture.run, ...fixture.scenarios.map((s) => s.id)];
  for (const id of ids)
    if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new RangeError(`Not a run id: ${id}`);
  if (new Set(ids).size !== ids.length) throw new RangeError("The fixture's run ids repeat");
  for (const id of ids) if (await exists(id)) throw new RangeError(`Run ${id} exists already`);
  const bundles: Record<string, Record<string, Uint8Array>> = {};
  const text = new TextDecoder();
  for (const [hash, entries] of Object.entries(fixture.bundles)) {
    if (!HASH_PATTERN.test(hash)) throw new RangeError(`Not a bundle hash: ${hash}`);
    bundles[hash] = {};
    const files: Record<string, string> = {};
    for (const [path, data] of Object.entries(entries)) {
      if (!isBundlePath(path)) throw new RangeError(`Not a bundle path: ${path}`);
      const bytes = decode(data, `${hash}/${path}`);
      bundles[hash][path] = bytes;
      files[path] = text.decode(bytes);
    }
    await loadBundle(files, { hash }).catch((e) => {
      throw new RangeError(`Not the bundle ${hash}: ${e instanceof Error ? e.message : e}`);
    });
  }
  return {
    bundles,
    repository: decode(fixture.repository, "the repository"),
    index: decode(fixture.index, "the index entry"),
  };
}

/** Every open request of `run`, with whom it is addressed to: the person it names (`named`), or
 * the run's owner. */
async function addressedRequests(api: ActorApi, run: string, owner: string) {
  const requests = await openRequests(api, run);
  if (!requests.length) return [];
  const names = new Map(
    (await api.stateData(run)).flatMap(({ instance, record }) => {
      const name = record.type === "request" ? namedIn(record.request) : undefined;
      return name ? [[`${instance}/${record.key}`, name] as const] : [];
    }),
  );
  return requests.map((q) => {
    const named = names.get(`${q.instance}/${q.key}`);
    return { ...q, to: named ?? owner, named: named !== undefined };
  });
}

const waitingFor = (requests: { instance: string; key: string; to: string }[]) =>
  requests.map(({ instance, key, to }) => ({ instance, key, to }));

/** The run's open requests `who` sees: those addressed to them, all of them for an admin; none
 * for anyone else (#788). */
async function requestsOf(api: ActorApi, who: Principal, run: string) {
  const requests = await addressedRequests(api, run, (await api.run(run)).owner.id);
  return requests.filter((q) => addressedTo(who, q.to));
}

/** The person in whose place `who` answers `request`: an admin, one that names somebody else (the
 * engine records both); undefined where they answer their own. */
const inPlaceOf = (who: Principal, request: { to: string; named: boolean }) =>
  request.named && request.to !== who.user
    ? ({ kind: "person", id: request.to } as const)
    : undefined;

/** Answers the run's open request `key` with `write`, as the caller. */
async function respond(
  api: ActorApi,
  who: Principal,
  run: string,
  key: string,
  write: (kind: string) => AnswerWrite,
  of?: string,
): Promise<void> {
  const request = (await requestsOf(api, who, run)).find(
    (q) => q.key === key && (of === undefined || q.instance === of),
  );
  if (!request) throw new RangeError(`No request ${key}`);
  const { instance, state, kind } = request;
  const as = inPlaceOf(who, request);
  const outcome = await api.answer(
    run,
    { instance, state, key },
    write(kind),
    ...(as ? [{ as }] : []),
  );
  if (as && !outcome.accepted) throw new Error(outcome.detail ?? outcome.refusal);
}

/** Where a call naming `run` is answered: in the run's own instance (its answer), or here
 * (undefined). */
function away<T>(
  ctx: FsmContext,
  run: unknown,
  call: (server: Remote<RunMethods>) => Promise<T>,
): Promise<T> | undefined {
  if (!inOwnInstance(ctx, run)) return undefined;
  return call(runInstance(ctx, run));
}

/** The hashes of the process bundles a store holds (`/bundles/<hash>/`, as `importRun` writes). */
async function bundleHashes(files: EngineHost["files"]): Promise<string[]> {
  if (!(await files.exists("/bundles"))) return [];
  const out: string[] = [];
  for await (const entry of files.list("/bundles")) if (entry.kind !== "file") out.push(entry.name);
  return out;
}

/** Whether `run` is listed here: a run's own instance lists that run alone (the original a
 * Restart from here copied there is read, never listed: its own instance lists it). */
const ownRun = (ctx: FsmContext, run: string) => ctx.key === undefined || run === ctx.key;

/** The runs placed in their own instance, joined with this instance's own (`local`), newest
 * first. */
const newest = (a: { startedAt?: number; run: string }, b: { startedAt?: number; run: string }) =>
  (b.startedAt ?? 0) - (a.startedAt ?? 0) || (a.run < b.run ? 1 : a.run > b.run ? -1 : 0);

/** One run as its view shows it, read in this instance (`run`). */
async function runHere(ctx: FsmContext, who: Principal, run: string) {
  const host = await engineOf(ctx);
  const api = host.as(who);
  const model = await readRun(api, run);
  const items = model.run.live ? await api.stateData(run).catch(() => []) : [];
  const forms = new Map(
    items.flatMap(({ instance, record }) =>
      record.type === "request"
        ? [
            [
              `${instance}/${record.key}`,
              {
                schema: record.request.schema,
                ...(record.request.options ? { options: record.request.options } : {}),
                ...(record.request.files ? { files: record.request.files } : {}),
              },
            ] as const,
          ]
        : [],
    ),
  );
  const shown = items.flatMap(({ instance, record }) =>
    record.type === "view"
      ? record.blocks.flatMap((b) =>
          b.kind === "file"
            ? [{ instance, key: record.key, path: b.path, label: b.label ?? b.path }]
            : [],
        )
      : [],
  );
  // a run just ended may still be writing its last entries
  await host.history.settled(run).catch(() => {});
  const open = model.run.live ? await addressedRequests(api, run, model.run.owner.id) : [];
  const toOf = new Map(open.map((q) => [`${q.instance}/${q.key}`, q.to]));
  const history = await historyOf(host, api, run);
  // an open question is told to whom it asks alone; the others see `waiting`
  const told = history.asked.filter(
    (q) => q.answer || !model.run.live || addressedTo(who, q.to ?? model.run.owner.id),
  );
  return {
    ...model,
    requests: model.requests
      .map((q) => ({ ...q, to: toOf.get(`${q.instance}/${q.key}`) ?? model.run.owner.id }))
      .filter((q) => addressedTo(who, q.to))
      .map((q) => ({ ...q, ...forms.get(`${q.instance}/${q.key}`) })),
    waiting: waitingFor(open),
    history: { ...history, asked: told },
    shown,
  };
}

type ListedRun = RunListEntry & { waiting: Waiting[] };

/** What a run that asked somebody came to: with its last question and whoever gave the answer, where the
 * run itself asked it. What its sub-processes asked several people has no one question and name. */
function outcomeOf({ instance, message, answer }: AskedQuestion, said: string) {
  const by = answer?.inPlaceBy ?? answer?.by;
  return instance === "root" ? { asked: message, said, ...(by ? { by } : {}) } : { said };
}

const methods = {
  /** Runs the library set `set` (the app runtime's `library` setting, told once per workspace by
   * link.ts). */
  useLibrary: (ctx, set: string) => useLibrary(ctx, set),
  /** Runs the agent states nothing binds on `name` (the app runtime's `agents` setting, told once
   * per workspace by link.ts): `scripted` or `model` (agents.ts). */
  useAgents: async (ctx, name: string) => {
    useAgents(ctx, name);
    // the runs in their own instances run on it too
    await eachRun(ctx, (run) => run.useAgents(name));
  },
  /** The main instance's library set and agents, as a run's own instance takes them when it
   * makes its engine (engine.ts). */
  settings: (ctx) => ({
    library: ctx.state.get("library") ?? "apps",
    ...(ctx.state.get("agents") !== undefined ? { agents: ctx.state.get("agents") } : {}),
  }),
  /** The runtime half's answer to an agent's step (agents.ts, model.ts): true when a call was
   * waiting for it. */
  agentStep: async (ctx, id: string, answer: AgentStepAnswer, run?: string): Promise<boolean> =>
    (await away<boolean>(ctx, run, (r) => r.agentStep(id, answer, run))) ??
    answerStep(ctx, id, answer),
  processes: async (ctx, who: Principal) => {
    const host = await engineOf(ctx);
    return library(host.as(who), host.library);
  },
  /** Starts a run of `process`: in the main instance, checked, numbered and placed in an instance
   * of its own, where it starts (`runId`, that instance's key). */
  start: async (
    ctx,
    who: Principal,
    process: string,
    params: Record<string, unknown> = {},
    runId?: string,
  ): Promise<RunInfo> => {
    if (ctx.key !== undefined && runId !== ctx.key)
      throw new Error(`Run ${String(runId)} does not start in the instance of ${ctx.key}`);
    const host = await engineOf(ctx);
    const api = host.as(who);
    const found = (await library(api, host.library)).find((p) => p.name === process);
    if (!found) throw new RangeError(`No process ${process}`);
    for (const p of found.required)
      if (String(params[p] ?? "").trim() === "")
        throw new RangeError(`${process}: ${p} is required`);
    // typed by the process's parameter schema, as the engine's Start form types its drafts
    const form = startForm(await api.definition(found.hash));
    const parameters = parametersFrom(form.parameters, (field) => {
      const v = params[field.slice("draft_".length)];
      return v === "" ? undefined : v;
    });
    if (ctx.key === undefined) {
      const run = host.nextRun();
      placeRun(ctx, run);
      return runInstance(ctx, run).start(who, process, params, run);
    }
    const started = await api.start({ process: found.hash, parameters, runId: ctx.key });
    // the agent that started it for its user, when one did: its mark as a job (jobs.ts)
    if (who.agent) ctx.state.map("job-agent").put(started.run, String(who.agent));
    await host.settle(started.run);
    return api.run(started.run);
  },
  /** Every run as a job (jobs.ts): its process, owner, status and times, and the agent that
   * started it; read as `who` (the runtime's own work without). */
  jobRuns: async (ctx, who?: Principal): Promise<RunJob[]> => {
    const host = await engineOf(ctx);
    const runs = (who ? await host.as(who).runs() : await host.api.runs(HOST)).filter((r) =>
      ownRun(ctx, r.run),
    );
    const own = bindActor(host.api, HOST);
    const here = await Promise.all(runs.map(async (r) => runJob(ctx, r, await openCount(own, r))));
    const placed = await eachRun<RunJob[]>(ctx, (r) => r.jobRuns(who));
    return [...here, ...placed.flat()].sort(newest);
  },
  /** One run as a job, as `who` reads it (`run.read`): with its log, the run's history entries
   * after the `since`-th, each one line as the debugger's History panel lists it. */
  jobRun: async (ctx, who: Principal, run: string, since = 0): Promise<RunJob & JobLog> => {
    const there = away<RunJob & JobLog>(ctx, run, (r) => r.jobRun(who, run, since));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    const info = await api.run(run);
    const entries = await allEntries(api, run);
    const from = Math.max(0, Number(since) || 0);
    const { asked, outcome } = info.live ? { asked: [] } : await historyOf(host, api, run);
    const last = asked.at(-1);
    return {
      ...runJob(ctx, info, await openCount(bindActor(host.api, HOST), info)),
      ...(outcome && last ? { outcome: outcomeOf(last, outcome) } : {}),
      log: entries.slice(from).map((e, i) => ({
        stamp: from + i + 1,
        at: stampTime(e.stamp) ?? info.startedAt ?? 0,
        text: logLine(e),
      })),
      stamp: entries.length,
    };
  },
  /** Every open request of the live runs (the runtime's own work: the runtime half opens each as
   * its addressee's view, requests.ts), and those not told yet (`fresh`), now marked told. */
  requests: async (ctx): Promise<{ open: AddressedRequest[]; fresh: AddressedRequest[] }> => {
    const host = await engineOf(ctx);
    const api = bindActor(host.api, HOST);
    const open: AddressedRequest[] = [];
    for (const r of await host.api.runs(HOST)) {
      if (!r.live || !ownRun(ctx, r.run)) continue;
      for (const q of await addressedRequests(api, r.run, r.owner.id).catch(() => []))
        open.push({
          run: r.run,
          process: r.process,
          owner: r.owner.id,
          to: q.to,
          instance: q.instance,
          key: q.key,
          visit: q.visit,
          kind: q.kind,
          message: q.message,
        });
    }
    const told = new Set(ctx.state.get("requests-told"));
    const fresh = open.filter((q) => !told.has(toldKey(q)));
    // kept for the open ones alone: an answered request is not told again
    ctx.state.put(
      "requests-told",
      open.map((q) => toldKey(q)),
    );
    // each run in its own instance tells its own requests once
    for (const placed of await eachRun(ctx, (r) => r.requests())) {
      open.push(...placed.open);
      fresh.push(...placed.fresh);
    }
    return { open, fresh };
  },
  /** The process `run` is of (undefined: no such run): the runtime half names a run by it for
   * the runtime's path rules (members.ts). */
  processOf: async (ctx, run: string): Promise<string | undefined> =>
    (await away<string | undefined>(ctx, run, (r) => r.processOf(run))) ??
    (await (await engineOf(ctx)).api.run(HOST, run).catch(() => undefined))?.process,
  /** The runs `who` reads, each with the open requests addressed to them (none of another
   * member's, but for an admin). */
  runs: async (ctx, who: Principal): Promise<ListedRun[]> => {
    const api = (await engineOf(ctx)).as(who);
    const { model } = await readRuns(api, { runsPage: Number.MAX_SAFE_INTEGER });
    const here = await Promise.all(
      model.runs
        .filter((r) => ownRun(ctx, r.run))
        .map(async (r) => {
          const open = r.requests.length
            ? await addressedRequests(api, r.run, r.owner.id).catch(() => [])
            : [];
          return {
            ...r,
            requests: open
              .filter((q) => addressedTo(who, q.to))
              .map(({ to: _to, named: _named, ...q }) => q),
            waiting: waitingFor(open),
          };
        }),
    );
    const placed = await eachRun<ListedRun[]>(ctx, (r) => r.runs(who));
    return [...here, ...placed.flat()].sort(newest);
  },
  /** One run as its view shows it: the engine's projection, each open request with what its form
   * needs (its answer's schema, a choice's options, a files request's limits), and the files its
   * states show (`ctx.show`), to preview. */
  run: async (ctx, who: Principal, run: string): Promise<RunView> =>
    away(ctx, run, (r) => r.run(who, run)) ?? runHere(ctx, who, run),
  /** Answers the open request `key` (of `instance`, when several instances ask it). */
  answer: async (
    ctx,
    who: Principal,
    run: string,
    key: string,
    value: unknown,
    instance?: string,
  ): Promise<RunInfo> => {
    const there = away<RunInfo>(ctx, run, (r) => r.answer(who, run, key, value, instance));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    await respond(api, who, run, key, (kind) => accept(kind, value), instance);
    await host.settle(run);
    return api.run(run);
  },
  decline: async (
    ctx,
    who: Principal,
    run: string,
    key: string,
    reason: string,
    instance?: string,
  ): Promise<RunInfo> => {
    const there = away<RunInfo>(ctx, run, (r) => r.decline(who, run, key, reason, instance));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    if (!reason.trim()) throw new RangeError("A decline needs a reason");
    await respond(
      api,
      who,
      run,
      key,
      () => ({ action: "decline", reason: reason.trim() }),
      instance,
    );
    await host.settle(run);
    return api.run(run);
  },
  /** Stages a file for the run's open files request `key` (of instance `of`, when several
   * instances ask it), as the caller: checked against the request's limits (its `accept`, sizes).
   * Returns the staged upload an answer names. */
  upload: async (
    ctx,
    who: Principal,
    run: string,
    key: string,
    file: UploadedFile,
    of?: string,
  ): Promise<StagedUpload> => {
    const there = away<StagedUpload>(ctx, run, (r) => r.upload(who, run, key, file, of));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    const request = (await requestsOf(api, who, run)).find(
      (q) => q.key === key && (of === undefined || q.instance === of),
    );
    if (!request) throw new RangeError(`No request ${key}`);
    const bytes = bytesOf(file.data);
    const { instance, state } = request;
    return host.engine.uploadFile(
      {
        run,
        address: { instance, state, key },
        field: "files",
        name: file.name,
        type: file.type,
        size: bytes.length,
      },
      (async function* () {
        yield bytes;
      })(),
      host.actor(who),
    );
  },
  /** An instance's files (its `data/` and `inputs/`) as one archive of `format`, the engine makes
   * on the fly (#649): now, or as they were at a history entry (`at`, a stamp). `run.read`. Its
   * file name and media type, and its bytes in base64. */
  archive: async (
    ctx,
    who: Principal,
    run: string,
    instance: string,
    format: "zip" | "tar.gz",
    at?: string,
  ): Promise<FilesArchive> => {
    const there = away<FilesArchive>(ctx, run, (r) => r.archive(who, run, instance, format, at));
    if (there) return there;
    const host = await engineOf(ctx);
    const uri = formatRunFolderUri({ scope: instance, path: "", ...(at ? { at } : {}) });
    const opened = await host.history.openArchive(run, uri, {
      actor: host.actor(who),
      format,
    });
    const chunks: Uint8Array[] = [];
    for await (const chunk of opened.content) chunks.push(chunk);
    let text = "";
    for (const chunk of chunks) for (const b of chunk) text += String.fromCharCode(b);
    return { name: opened.archive.name, type: opened.archive.type, data: btoa(text) };
  },
  /** Imports a registered run and its scenarios (an owner's: `process.publish`): its pinned
   * bundles published, its repository and index entry in the run store, each scenario an
   * alternative of it whose agents replay its recorded calls (a paused one's Run control paused),
   * then a new engine over the store, which resumes the scenarios. */
  importRun: async (ctx, who: Principal, fixture: RunFixture) => {
    if (!grants(who.level as Level, "process.publish", who.user))
      throw new Error(`${who.user} may not import a run: it is an owner's`);
    const host = await engineOf(ctx);
    // the whole fixture is checked before anything is written
    const checked = await checkFixture(
      fixture,
      async (id) =>
        inOwnInstance(ctx, id) ||
        host.api.run(HOST, id).then(
          () => true,
          () => false,
        ),
    );
    const { files } = host;
    for (const [hash, entries] of Object.entries(checked.bundles))
      for (const [path, bytes] of Object.entries(entries))
        await files.write(`/bundles/${hash}/${path}`, [bytes]);
    const unbundle = webrunVcs({ reflog: false }).unbundle;
    if (!unbundle) throw new Error("the vcs layer cannot read bundles");
    host.held.add(fixture.run);
    for (const sc of fixture.scenarios) host.held.add(sc.id);
    await unbundle(files, runFolder(fixture.run), [checked.repository], []);
    await files.write(`/${runIndexPath(fixture.run)}`, [checked.index]);
    for (const s of fixture.scenarios)
      await host.history.alternative({
        run: fixture.run,
        at: s.at,
        alt: s.id,
        owner: fixture.owner,
        agents: { default: "recorded" },
      });
    // a paused scenario's Run control, as a debugger leaves it (the engine's debug store)
    const encoder = new TextEncoder();
    for (const s of fixture.scenarios.filter((s) => s.paused))
      await files.write(`/debug/runs/${s.id}/control.json`, [
        encoder.encode(
          `${JSON.stringify({ layout: 1, run: s.id, paused: true, breakpoints: [] }, null, 2)}\n`,
        ),
      ]);
    // this engine resumes the scenarios (each with its Run control), beside its own live runs
    await resumeRunning(host.api, HOST);
    return { run: fixture.run, scenarios: fixture.scenarios.map((s) => s.id) };
  },
  /** The paths of an instance's files (`run.read`). */
  files: async (ctx, who: Principal, run: string, instance: string): Promise<string[]> =>
    (await away<string[]>(ctx, run, (r) => r.files(who, run, instance))) ??
    (await engineOf(ctx)).as(who).files(run, instance),
  /** An instance's file as text, now or at a history entry (`run.read`). */
  readFile: async (
    ctx,
    who: Principal,
    run: string,
    instance: string,
    path: string,
    at?: string,
  ): Promise<string | undefined> => {
    const there = away<string | undefined>(ctx, run, (r) =>
      r.readFile(who, run, instance, path, at),
    );
    if (there) return there;
    return (await engineOf(ctx)).as(who).readFile(run, instance, path, at ? { at } : {});
  },
  terminate: async (ctx, who: Principal, run: string): Promise<RunInfo> => {
    const there = away<RunInfo>(ctx, run, (r) => r.terminate(who, run));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    if ((await api.run(run)).live) await api.terminate(run);
    await host.settle(run);
    return api.run(run);
  },
  cancel: async (ctx, who: Principal, run: string): Promise<RunInfo> => {
    const there = away<RunInfo>(ctx, run, (r) => r.cancel(who, run));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    if ((await api.run(run)).live) await api.cancel(run, { grace: 0 });
    await host.settle(run);
    return api.run(run);
  },
  /** The debugger's panels of `target` for the member (#786): the context and `panel`'s model. */
  debugRead: async (
    ctx,
    who: Principal,
    target: DebuggerTarget,
    panel: DebuggerPanel,
  ): Promise<DebuggerPanelRead> => {
    needDebug(who);
    const there = away<DebuggerPanelRead>(ctx, "run" in target ? target.run : undefined, (r) =>
      r.debugRead(who, target, panel),
    );
    if (there) return there;
    const host = await engineOf(ctx);
    const api = bindActor(debuggerApi(ctx, host), host.actor(who));
    const state = await debuggerOf(host, api, who, target);
    const read = await readDebugger(
      api,
      target,
      state.session,
      state.shared,
      { groupPage: GROUP_PAGE },
      state.charts,
    );
    const models: DebuggerPanelRead["models"] = {};
    if (panel === "timeline") {
      if (state.session)
        models.timeline = await readTimeline(api, state.session, { maxTracks: MAX_TRACKS });
    } else if (read.models[panel]) Object.assign(models, { [panel]: read.models[panel] });
    return { context: read.context, live: read.live, models };
  },
  /** An action of a debugger's panel, as the member (#786): does its work, or throws its
   * refusal. Returns the run a Start or a Restart from here created, to open. */
  debugAct: async (
    ctx,
    who: Principal,
    target: DebuggerTarget,
    panel: DebuggerPanel,
    action: string,
    input: Record<string, unknown> = {},
  ): Promise<{ started: string | null }> => {
    needDebug(who);
    const there = away<{ started: string | null }>(
      ctx,
      "run" in target ? target.run : undefined,
      (r) => r.debugAct(who, target, panel, action, input),
    );
    if (there) return there;
    const host = await engineOf(ctx);
    const api = bindActor(debuggerApi(ctx, host), host.actor(who));
    const state = await debuggerOf(host, api, who, target);
    const live = "run" in target ? (await api.run(target.run)).live : false;
    const effect = await debuggerAction(
      api,
      { target, ...(state.session ? { session: state.session } : {}), live },
      panel,
      action,
      { value: input },
    );
    applyDebuggerEffect(state.shared, effect);
    if ("run" in target) await host.settle(target.run);
    // a Start or a Restart from here made its run in an instance of its own
    if (effect.started)
      await (inOwnInstance(ctx, effect.started)
        ? runInstance(ctx, effect.started).settle(effect.started)
        : ctx.key !== undefined && effect.started !== ctx.key
          ? mainInstance(ctx).settle(effect.started)
          : host.settle(effect.started));
    return { started: effect.started ?? null };
  },
  /** A run as the debugger draws it (#483): its model, built from its history and its
   * processes' charts, and, while it is live, its Run control. An owner's, as every debugger. */
  debugRun: async (
    ctx,
    who: Principal,
    run: string,
  ): Promise<{
    model: Run;
    live: boolean;
    status: RunInfo["status"];
    control: RunControlState | null;
  }> => {
    needDebug(who);
    const there = away<{
      model: Run;
      live: boolean;
      status: RunInfo["status"];
      control: RunControlState | null;
    }>(ctx, run, (r) => r.debugRun(who, run));
    if (there) return there;
    const api = (await engineOf(ctx)).as(who);
    const info = await api.run(run);
    const entries = await allEntries(api, run);
    const definitions: Record<string, RunDefinition> = {};
    for (const e of entries)
      if (e.type === "start" && !definitions[e.process])
        definitions[e.process] = { chart: (await api.definition(e.hash)).chart };
    return {
      model: runOf(run, `${info.process} ${run}`, entries, definitions),
      live: info.live,
      status: info.status,
      control: info.live ? await api.control(run) : null,
    };
  },
  /** The debugger's expressions (watches, breakpoints' conditions), each over the data given with
   * it, in the engine's own expression language. */
  evaluate: (_ctx, who: Principal, asked: Evaluation[]): Evaluated[] => {
    needDebug(who);
    return asked.map(({ expression, context }) => {
      try {
        return { value: evaluateCel(expression, context) ?? null };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    });
  },
  /** A live act of the debugger on `run` (#483), as the member: does it, or throws its refusal. */
  debugControl: async (ctx, who: Principal, run: string, control: DebugControl): Promise<void> => {
    needDebug(who);
    const there = away<void>(ctx, run, (r) => r.debugControl(who, run, control));
    if (there) return there;
    const host = await engineOf(ctx);
    const api = host.as(who);
    if (control.act === "continue") await api.continue(run);
    else if (control.act === "pause") await api.pause(run);
    else if (control.act === "step")
      await api.step(run, {
        ...(control.kind ? { kind: control.kind } : {}),
        ...(control.instance ? { instance: control.instance } : {}),
      });
    else if (control.act === "force")
      await api.force(run, {
        event: control.event,
        ...(control.instance ? { instance: control.instance } : {}),
      });
    else if (control.act === "breakpoints") await api.setBreakpoints(run, control.breakpoints);
    await host.settle(run);
  },
  // ---- between the run directory and the runs' own instances (runs.ts, statewalker-root#793) --

  /** The engine API of this instance, called for another as `who` (null: the host's own work):
   * what the debugger's federated API asks a run's own instance. */
  engine: async (ctx, who: Principal | null, method: string, args: unknown[] = []) => {
    if (
      !WIRED_METHODS.includes(method) ||
      !(ENGINE_API_METHODS as readonly string[]).includes(method)
    )
      throw new Error(`No engine method ${method}`);
    const host = await engineOf(ctx);
    const actor = who ? host.actor(who) : HOST;
    const api = host.api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    return api[method]?.(actor, ...args);
  },
  /** Resolves once `run` rests and its history is written (engine.ts `settle`). */
  settle: async (ctx, run: string): Promise<void> => {
    const there = away<void>(ctx, run, (r) => r.settle(run));
    if (there) return there;
    await (await engineOf(ctx)).settle(run);
  },
  /** `run` copied for Restart from here elsewhere (`run.restore`, checked where it lives). */
  runCopy: async (ctx, who: Principal | null, run: string): Promise<WireCopy> => {
    const there = away<WireCopy>(ctx, run, (r) => r.runCopy(who, run));
    if (there) return there;
    const host = await engineOf(ctx);
    const actor = who ? host.actor(who) : HOST;
    return toWire(
      await bundleRun({ engine: host.engine, vcs: webrunVcs({ reflog: false }) }, actor, run),
    );
  },
  /** `run`'s entry in the run index, as its own store holds it: a Restart from here in another
   * instance reads the original there (`restartFromBundle`). */
  runIndexEntry: async (ctx, run: string): Promise<Uint8Array[] | undefined> => {
    const there = away<Uint8Array[] | undefined>(ctx, run, (r) => r.runIndexEntry(run));
    if (there) return there;
    if (!isRunId(run)) throw new RangeError(`${JSON.stringify(run)} is not a run id`);
    const { files } = await engineOf(ctx);
    const path = `/${runIndexPath(run)}`;
    return (await files.exists(path)) ? all(files.read(path)) : undefined;
  },
  /** The process bundles of `run`'s store that `have` does not name, as text by path: the
   * alternative of a Restart from here runs the original's bundles, an imported run's among them,
   * which no library publishes (`restartHere`). */
  runBundles: async (
    ctx,
    run: string,
    have: string[],
  ): Promise<Record<string, Record<string, string>>> => {
    const there = away<Record<string, Record<string, string>>>(ctx, run, (r) =>
      r.runBundles(run, have),
    );
    if (there) return there;
    const { files } = await engineOf(ctx);
    const out: Record<string, Record<string, string>> = {};
    for (const hash of await bundleHashes(files))
      if (!have.includes(hash)) {
        const bundle = await readBundleFiles(files, hash);
        if (bundle) out[hash] = bundle;
      }
    return out;
  },
  /** Restart from here into the alternative's own instance: placed by the main instance. */
  restartRun: (
    ctx,
    who: Principal | null,
    run: string,
    request: RestartRequest & { runId: string },
  ) => restartRun(ctx, who, run, request),
  /** Makes the alternative `request.runId` of `run` here, its own instance, from a copy of the
   * original fetched through the main instance. */
  restartHere: async (
    ctx,
    who: Principal | null,
    run: string,
    request: RestartRequest & { runId: string },
  ): Promise<RunInfo> => {
    if (ctx.key === undefined || request.runId !== ctx.key)
      throw new Error(`The alternative ${request.runId} is not made in this instance`);
    const host = await engineOf(ctx);
    const actor = who ? host.actor(who) : HOST;
    // the original's index entry, read where the original lives: restartFromBundle reads the
    // original's process and rights from it, and the alternative's engine never resumes it
    // (`ownRunsOnly`, engine.ts)
    const path = `/${runIndexPath(run)}`;
    if (isRunId(run) && !(await host.files.exists(path))) {
      const entry = await mainInstance(ctx).runIndexEntry(run);
      if (entry) await host.files.write(path, entry);
    }
    const missing = await mainInstance(ctx).runBundles(run, await bundleHashes(host.files));
    const encoder = new TextEncoder();
    for (const [hash, bundle] of Object.entries(
      (missing ?? {}) as Record<string, Record<string, string>>,
    ))
      for (const [file, text] of Object.entries(bundle))
        await host.files.write(`/bundles/${hash}/${file}`, [encoder.encode(text)]);
    const info = await restartFromBundle(
      { engine: host.engine, vcs: webrunVcs({ reflog: false }), api: host.api },
      actor,
      run,
      async (a, original) => fromWire(await mainInstance(ctx).runCopy(wire(host, a), original)),
      request,
    );
    await host.settle(info.run);
    return info;
  },
  /** The instance's alarm (`ctx.alarm`): a sleeping run's timer came due. What it moved (a run
   * ended, a request opened) is told to the app runtime, which nobody may be calling now: its
   * runtime half reads the runs again (requests.ts, jobs.ts; statewalker-platform#454). Each run
   * it moved is announced as that run's change, so only its debugger reloads; an alarm that moved
   * none (the engine's own wake, after a cancel) announces nothing (statewalker-platform#554). */
  alarm: async (ctx) => {
    for (const run of await (await engineOf(ctx)).wake()) ctx.emit(changed(RunsChanged, { run }));
  },
} satisfies ServerOf<EngineApi, typeof state>; // the gateway's methods (api.ts), each with its context

export const server = defineServer(methods, { state });
