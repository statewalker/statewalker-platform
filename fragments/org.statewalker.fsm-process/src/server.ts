// The FSM process fragment's server half: the engine of this app runtime, in the fragment's
// instance (one per app runtime, ADR fsm-process-engine-as-fragment point 2; engine.ts). Only the
// app runtime calls it, so the caller it names (`who`) is the one the runtime authorized; the
// policy grants by that caller's level (point 5). What the views show comes from the engine's own
// projection (`readRun`, `readRuns`, `openRequests`, statewalker-root#784). An act returns once
// what it changed is written, so the views read again see it.

import { defineServer, type FragmentLink, type Kv, type Principal } from "@statewalker/core.kernel";
import {
  type ActorApi,
  type AnswerWrite,
  applyDebuggerEffect,
  type Breakpoint,
  bindActor,
  type DebuggerModels,
  type DebuggerPanel,
  type DebuggerRead,
  type DebuggerTarget,
  debuggerAction,
  formatRunFolderUri,
  type HistoryEntry,
  loadBundle,
  openRequests,
  parametersFrom,
  type RunControlState,
  type RunInfo,
  readDebugger,
  readRun,
  readRuns,
  readTimeline,
  resumeRunning,
  runFolder,
  runIndexPath,
  startForm,
  webrunVcs,
} from "@statewalker/fsm.process";
import { type AgentStepAnswer, answerStep, useAgents } from "./agents.js";
import type { LibraryProcess } from "./api.js";
import { type RunDefinition, runOf } from "./debug-model.js";
import type { Run } from "./debug-run.js";
import {
  addressedTo,
  type EngineHost,
  engineOf,
  grants,
  HOST,
  type Level,
  type LibrarySet,
  useLibrary,
} from "./engine.js";
import { LIBRARIES } from "./library/index.js";

/** The event the instance sends its app runtime (`ctx.emit`) when its runs moved by themselves
 * (a timer): the runtime half reads them again. */
export const RUNS_MOVED = { type: "runs-moved" } as const;

/** A run as the Jobs views list it (jobs.ts). */
export type RunJob = {
  run: string;
  process: string;
  owner: string;
  status: RunInfo["status"];
  startedAt?: number;
  endedAt?: number;
  agent?: string;
  /** It has an open request (statewalker-platform#461): it waits on a person's answer. */
  waitsOn?: "request";
};

/** A run's log as a job's: its history entries, numbered from 1, and the last one's number. */
export type JobLog = { log: { stamp: number; at: number; text: string }[]; stamp: number };

/** An open request of a live run, as the runtime half opens its view and tells its addressee
 * (requests.ts): its run, the run's process and owner (the addressee), and the request. */
export type AddressedRequest = {
  run: string;
  process: string;
  owner: string;
  instance: string;
  key: string;
  visit: number;
  kind: string;
  message: string;
};

/** The open requests already told to their addressees, in the instance's kv: each told once,
 * whenever the runtime half first hears of it (an act, or this instance's alarm). */
const TOLD = "requests-told";
const toldKey = (q: AddressedRequest) => `${q.run}/${q.instance}/${q.key}/${q.visit}`;

/** Where the agent that started a run is kept, in the instance's kv. */
const agentKey = (run: string) => `job-agent/${run}`;

const runJob = (kv: Kv, r: RunInfo, requests = 0): RunJob => {
  const agent = kv.get<string>(agentKey(r.run));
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

/** The time a history entry's stamp was taken at (`20261210T081608123Z-000000`). */
const stampTime = (stamp: string): number | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z/.exec(stamp);
  if (!m) return undefined;
  const [y, mo, d, h, mi, sec, ms] = m.slice(1).map(Number) as number[];
  return Date.UTC(y as number, (mo as number) - 1, d, h, mi, sec, ms);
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
export type DebugControl =
  | { act: "continue" | "pause" }
  | { act: "step"; kind?: "into" | "over" | "out"; instance?: string }
  | { act: "force"; event: string; instance?: string }
  | { act: "breakpoints"; breakpoints: Breakpoint[] };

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

/** What a debugger's panel shows: every panel's context, the panel's model (the timeline read
 * apart, only for it). */
export type DebuggerPanelRead = Omit<DebuggerRead, "models"> & {
  models: { [P in DebuggerPanel]?: DebuggerModels[P] };
};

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

/** A request's file, as an upload carries it: its name, media type and bytes (base64). */
export type UploadedFile = { name: string; type: string; data: string };

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** A registered run to import (statewalker-fsm's DocSite example keeps one, `examples/run`): its
 * id, the bundles it is pinned to (each file's bytes in base64, by its path in the bundle), its
 * repository as a git bundle and its run index entry (base64), and its scenarios: alternatives of
 * it from a step (`at`), their agents replaying the run's recorded calls, opened paused or not. */
export type RunFixture = {
  run: string;
  bundles: Record<string, Record<string, string>>;
  repository: string;
  index: string;
  owner: { kind: "person"; id: string };
  scenarios: { id: string; at: string; paused?: boolean }[];
};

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

/** The run's open requests `who` sees: all of them for its owner, the requests' addressee, or
 * an admin; none for anyone else (#788). */
async function requestsOf(api: ActorApi, who: Principal, run: string) {
  if (!addressedTo(who, (await api.run(run)).owner.id)) return [];
  return openRequests(api, run);
}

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
  await api.answer(run, { instance, state, key }, write(kind));
}

export const server = defineServer({
  /** Runs the library set `set` (the app runtime's `library` setting, told once per workspace by
   * link.ts). */
  useLibrary: (ctx, set: string) => useLibrary(ctx, set),
  /** Runs the agent states nothing binds on `name` (the app runtime's `agents` setting, told once
   * per workspace by link.ts): `scripted` or `model` (agents.ts). */
  useAgents: (ctx, name: string) => useAgents(ctx, name),
  /** The runtime half's answer to an agent's step (agents.ts, model.ts): true when a call was
   * waiting for it. */
  agentStep: (ctx, id: string, answer: AgentStepAnswer) => answerStep(ctx, id, answer),
  processes: async (ctx, who: Principal) => {
    const host = await engineOf(ctx);
    return library(host.as(who), host.library);
  },
  start: async (ctx, who: Principal, process: string, params: Record<string, unknown> = {}) => {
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
    const started = await api.start({ process: found.hash, parameters, runId: host.nextRun() });
    // the agent that started it for its user, when one did: its mark as a job (jobs.ts)
    if (who.agent) ctx.kv.put(agentKey(started.run), String(who.agent));
    await host.settle(started.run);
    return api.run(started.run);
  },
  /** Every run as a job (jobs.ts): its process, owner, status and times, and the agent that
   * started it; read as `who` (the runtime's own work without). */
  jobRuns: async (ctx, who?: Principal): Promise<RunJob[]> => {
    const host = await engineOf(ctx);
    const runs = who ? await host.as(who).runs() : await host.api.runs(HOST);
    const own = bindActor(host.api, HOST);
    return Promise.all(runs.map(async (r) => runJob(ctx.kv, r, await openCount(own, r))));
  },
  /** One run as a job, as `who` reads it (`run.read`): with its log, the run's history entries
   * after the `since`-th, each one line as the debugger's History panel lists it. */
  jobRun: async (ctx, who: Principal, run: string, since = 0): Promise<RunJob & JobLog> => {
    const host = await engineOf(ctx);
    const api = host.as(who);
    const info = await api.run(run);
    const entries = await allEntries(api, run);
    const from = Math.max(0, Number(since) || 0);
    return {
      ...runJob(ctx.kv, info, await openCount(bindActor(host.api, HOST), info)),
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
      if (!r.live) continue;
      for (const q of await openRequests(api, r.run).catch(() => []))
        open.push({
          run: r.run,
          process: r.process,
          owner: r.owner.id,
          instance: q.instance,
          key: q.key,
          visit: q.visit,
          kind: q.kind,
          message: q.message,
        });
    }
    const told = new Set(ctx.kv.get<string[]>(TOLD) ?? []);
    const fresh = open.filter((q) => !told.has(toldKey(q)));
    // kept for the open ones alone: an answered request is not told again
    ctx.kv.put(
      TOLD,
      open.map((q) => toldKey(q)),
    );
    return { open, fresh };
  },
  /** The process `run` is of (undefined: no such run): the runtime half names a run by it for
   * the runtime's path rules (members.ts). */
  processOf: async (ctx, run: string): Promise<string | undefined> =>
    (await (await engineOf(ctx)).api.run(HOST, run).catch(() => undefined))?.process,
  /** The runs `who` reads, each with the open requests addressed to them (none of another
   * member's, but for an admin). */
  runs: async (ctx, who: Principal) =>
    (
      await readRuns((await engineOf(ctx)).as(who), { runsPage: Number.MAX_SAFE_INTEGER })
    ).model.runs.map((r) => (addressedTo(who, r.owner.id) ? r : { ...r, requests: [] })),
  /** One run as its view shows it: the engine's projection, each open request with what its form
   * needs (its answer's schema, a choice's options, a files request's limits), and the files its
   * states show (`ctx.show`), to preview. */
  run: async (ctx, who: Principal, run: string) => {
    const api = (await engineOf(ctx)).as(who);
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
    return {
      ...model,
      requests: addressedTo(who, model.run.owner.id)
        ? model.requests.map((q) => ({ ...q, ...forms.get(`${q.instance}/${q.key}`) }))
        : [],
      shown,
    };
  },
  /** Answers the open request `key` (of `instance`, when several instances ask it). */
  answer: async (
    ctx,
    who: Principal,
    run: string,
    key: string,
    value: unknown,
    instance?: string,
  ) => {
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
  ) => {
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
  ) => {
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
  ): Promise<{ name: string; type: string; data: string }> => {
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
    const checked = await checkFixture(fixture, async (id) =>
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
  files: async (ctx, who: Principal, run: string, instance: string) =>
    (await engineOf(ctx)).as(who).files(run, instance),
  /** An instance's file as text, now or at a history entry (`run.read`). */
  readFile: async (ctx, who: Principal, run: string, instance: string, path: string, at?: string) =>
    (await engineOf(ctx)).as(who).readFile(run, instance, path, at ? { at } : {}),
  terminate: async (ctx, who: Principal, run: string): Promise<RunInfo> => {
    const host = await engineOf(ctx);
    const api = host.as(who);
    if ((await api.run(run)).live) await api.terminate(run);
    await host.settle(run);
    return api.run(run);
  },
  cancel: async (ctx, who: Principal, run: string): Promise<RunInfo> => {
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
    const host = await engineOf(ctx);
    const api = host.as(who);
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
    const host = await engineOf(ctx);
    const api = host.as(who);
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
    if (effect.started) await host.settle(effect.started);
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
  /** A live act of the debugger on `run` (#483), as the member: does it, or throws its refusal. */
  debugControl: async (ctx, who: Principal, run: string, control: DebugControl): Promise<void> => {
    needDebug(who);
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
  /** The instance's alarm (`ctx.alarm`): a sleeping run's timer came due. What it moved (a run
   * ended, a request opened) is told to the app runtime, which nobody may be calling now: its
   * runtime half reads the runs again (requests.ts, jobs.ts; statewalker-platform#454). */
  alarm: async (ctx) => {
    await (await engineOf(ctx)).wake();
    ctx.emit(RUNS_MOVED);
  },
});

export type Link = FragmentLink<typeof server>;
