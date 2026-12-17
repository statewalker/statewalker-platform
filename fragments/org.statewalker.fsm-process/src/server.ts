// The FSM process fragment's server half: the engine of this app runtime, in the fragment's
// instance (one per app runtime, ADR fsm-process-engine-as-fragment point 2; engine.ts). Only the
// app runtime calls it, so the caller it names (`who`) is the one the runtime authorized; the
// policy grants by that caller's level (point 5). What the views show comes from the engine's own
// projection (`readRun`, `readRuns`, `openRequests`, statewalker-root#784). An act returns once
// what it changed is written, so the views read again see it.

import { defineServer, type FragmentLink, type Principal } from "@statewalker/core.kernel";
import {
  type ActorApi,
  type AnswerWrite,
  openRequests,
  type RunInfo,
  readRun,
  readRuns,
} from "@statewalker/fsm.process";
import type { LibraryProcess } from "./api.js";
import { engineOf } from "./engine.js";

/** The library as the views show it: each process the caller may start, its parameters and the
 * required ones (the Start form's drafts). */
async function library(api: ActorApi): Promise<LibraryProcess[]> {
  const processes: LibraryProcess[] = [];
  for (const entry of await api.processes()) {
    const hash = entry.hashes[entry.hashes.length - 1];
    if (!hash) continue;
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

/** Answers the run's open request `key` with `write`, as the caller. */
async function respond(
  api: ActorApi,
  run: string,
  key: string,
  write: (kind: string) => AnswerWrite,
): Promise<void> {
  const request = (await openRequests(api, run)).find((q) => q.key === key);
  if (!request) throw new RangeError(`No request ${key}`);
  const { instance, state, kind } = request;
  await api.answer(run, { instance, state, key }, write(kind));
}

export const server = defineServer({
  processes: async (ctx, who: Principal) => library((await engineOf(ctx)).as(who)),
  start: async (ctx, who: Principal, process: string, params: Record<string, unknown> = {}) => {
    const host = await engineOf(ctx);
    const api = host.as(who);
    const found = (await library(api)).find((p) => p.name === process);
    if (!found) throw new RangeError(`No process ${process}`);
    for (const p of found.required)
      if (String(params[p] ?? "").trim() === "")
        throw new RangeError(`${process}: ${p} is required`);
    const parameters = Object.fromEntries(
      Object.entries(params).filter(([p, v]) => found.parameters.includes(p) && v !== ""),
    );
    const started = await api.start({ process: found.hash, parameters, runId: host.nextRun() });
    await host.settle(started.run);
    return api.run(started.run);
  },
  runs: async (ctx, who: Principal) =>
    (await readRuns((await engineOf(ctx)).as(who), { runsPage: Number.MAX_SAFE_INTEGER })).model
      .runs,
  run: async (ctx, who: Principal, run: string) => readRun((await engineOf(ctx)).as(who), run),
  answer: async (ctx, who: Principal, run: string, key: string, value: unknown) => {
    const host = await engineOf(ctx);
    const api = host.as(who);
    await respond(api, run, key, (kind) => accept(kind, value));
    await host.settle(run);
    return api.run(run);
  },
  decline: async (ctx, who: Principal, run: string, key: string, reason: string) => {
    const host = await engineOf(ctx);
    const api = host.as(who);
    if (!reason.trim()) throw new RangeError("A decline needs a reason");
    await respond(api, run, key, () => ({ action: "decline", reason: reason.trim() }));
    await host.settle(run);
    return api.run(run);
  },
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
  /** The instance's alarm (`ctx.alarm`): a sleeping run's timer came due. */
  alarm: async (ctx) => (await engineOf(ctx)).wake(),
});

export type Link = FragmentLink<typeof server>;
