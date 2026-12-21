// One object per run (statewalker-root#793; ADR keyed-fragment-instances): each run the fragment
// starts lives in a keyed instance of its own, `<app runtime>/org.statewalker.fsm-process:<run>`,
// with an engine over that instance's storage, clock and lock, which advances that run alone. The
// main instance is the run directory: it holds the library, numbers the runs, and keeps which runs
// live in their own instance (`placeRun`). A server method that names a run is passed whole to
// that run's instance (`runInstance`); one that spans runs asks each and joins the answers. Runs
// the main instance holds itself (imported runs, and those started before #793) stay there.
//
// The debugger works over statewalker-fsm's federated engine API (`federatedEngineApi`, #770): a
// definition's Start makes its run in its own instance, and Restart from here makes the alternative
// in its own instance from a copy of the original (`restartFromBundle`, the copy as `WireCopy`).

import {
  checkInstanceKey,
  instancesOf,
  type Principal,
  type Remote,
} from "@statewalker/core.kernel";
import {
  type Actor,
  ENGINE_API_METHODS,
  type EngineApi,
  federatedEngineApi,
  type RestartRequest,
  type RunCopy,
  type RunInfo,
} from "@statewalker/fsm.process";
import { type EngineHost, HOST } from "./engine.js";
import type { server } from "./server.js";
import type { FsmContext } from "./stored.js";

/** The server methods of every instance of the fragment: its main one and each run's own. */
export type RunMethods = typeof server;

/** The runs placed in instances of their own: `run-object/<run>` (stored.ts). */
const placed = (ctx: FsmContext) => ctx.state.map("run-object");

/** Records that `run` lives in its own instance (before its first call reaches it). */
export function placeRun(ctx: FsmContext, run: string): void {
  checkInstanceKey(run);
  placed(ctx).put(run, true);
}

/** Whether this is the main instance and `run` lives in an instance of its own. */
export const inOwnInstance = (ctx: FsmContext, run: unknown): run is string =>
  ctx.key === undefined && typeof run === "string" && placed(ctx).get(run) === true;

/** The runs the main instance placed in instances of their own. */
export const placedRuns = (ctx: FsmContext): string[] =>
  placed(ctx)
    .list()
    .map(([run]) => run);

/** The server methods of `run`'s own instance. */
export const runInstance = (ctx: FsmContext, run: string): Remote<RunMethods> =>
  instancesOf<RunMethods>(ctx).get(run);

/** The server methods of the fragment's main instance (the run directory). */
export const mainInstance = (ctx: FsmContext): Remote<RunMethods> =>
  instancesOf<RunMethods>(ctx).main;

/** Asks every placed run's instance (`ask`) and joins the answers; an instance that fails is
 * left out and logged. */
export async function eachRun<T>(
  ctx: FsmContext,
  ask: (server: Remote<RunMethods>) => Promise<T>,
): Promise<T[]> {
  const answers = await Promise.all(
    placedRuns(ctx).map((run) =>
      ask(runInstance(ctx, run)).then(
        (answer): T | undefined => answer,
        (e) => {
          console.error(`org.statewalker.fsm-process: run ${run} did not answer:`, e);
          return undefined;
        },
      ),
    ),
  );
  return answers.filter((a): a is Awaited<T> => a !== undefined) as T[];
}

/** An actor as it crosses to another instance: its principal, or null for the host's own. */
export function wire(host: EngineHost, actor: Actor): Principal | null {
  const who = host.principal(actor);
  if (who === undefined) throw new Error(`The actor ${actor.id} was bound by no call`);
  return who;
}

/** The engine API methods an instance answers for another (`engine`): every one but `watch`, a
 * stream, and `as`. */
export const WIRED_METHODS: readonly string[] = ENGINE_API_METHODS.filter((m) => m !== "watch");

/** The engine API of `run`'s own instance, each call as the actor's principal. */
export function remoteApi(ctx: FsmContext, host: EngineHost, run: string): EngineApi {
  const server = runInstance(ctx, run);
  return new Proxy({} as EngineApi, {
    get: (_, method) => {
      if (typeof method !== "string" || !WIRED_METHODS.includes(method)) return undefined;
      return (actor: Actor, ...args: unknown[]) => server.engine(wire(host, actor), method, args);
    },
  });
}

/** A run copy as it crosses between instances: each stream read whole, in the order a copy is
 * read (the bundle, its LFS objects, the working files). */
export type WireCopy = {
  bundle: Uint8Array[];
  lfs?: { oid: string; size?: number; content: Uint8Array[] }[];
  working: { path: string; content: Uint8Array[] }[];
};

/** Every item of `items`, read. */
export const all = async <T>(items: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
};

async function* each<T>(items: readonly T[]): AsyncGenerator<T> {
  yield* items;
}

export async function toWire(copy: RunCopy): Promise<WireCopy> {
  const bundle = await all(copy.bundle);
  const lfs = copy.lfs
    ? await Promise.all(
        (await all(copy.lfs)).map(async (o) => ({
          oid: o.oid,
          ...(o.size !== undefined ? { size: o.size } : {}),
          content: await all(o.content),
        })),
      )
    : undefined;
  const working: WireCopy["working"] = [];
  for await (const file of copy.working)
    working.push({ path: file.path, content: await all(file.content) });
  return { bundle, ...(lfs ? { lfs } : {}), working };
}

export const fromWire = (copy: WireCopy): RunCopy => ({
  bundle: each(copy.bundle),
  ...(copy.lfs
    ? {
        lfs: each(
          copy.lfs.map((o) => ({
            oid: o.oid,
            ...(o.size !== undefined ? { size: o.size } : {}),
            content: each(o.content),
          })),
        ),
      }
    : {}),
  working: each(copy.working.map((f) => ({ path: f.path, content: each(f.content) }))),
});

/** A new run id where no instance can number it (a Restart from here in a run's own instance). */
export const freshRunId = () => `r-${crypto.randomUUID().slice(0, 13)}`;

/**
 * The engine API the debugger acts through. In the main instance: a definition's Start makes its
 * run in an instance of its own (numbered and placed here), and a placed run's calls go to its
 * instance. In a run's own instance: its run is its own, and Restart from here asks the main
 * instance for the alternative's instance (`restartRun`).
 */
export function debuggerApi(ctx: FsmContext, host: EngineHost): EngineApi {
  const own = host.api;
  if (ctx.key !== undefined)
    return federatedEngineApi({
      directory: own,
      runOf: () => own,
      newRunId: freshRunId,
      restart: async (actor, run, request) =>
        mainInstance(ctx).restartRun(wire(host, actor), run, request),
    });
  return federatedEngineApi({
    directory: own,
    runOf: (run) => (inOwnInstance(ctx, run) ? remoteApi(ctx, host, run) : own),
    newRunId: () => {
      const run = host.nextRun();
      placeRun(ctx, run);
      return run;
    },
    restart: (actor, run, request) => restartRun(ctx, wire(host, actor), run, request),
  });
}

/** Restart from here into the alternative's own instance (the main instance places it). */
export async function restartRun(
  ctx: FsmContext,
  who: Principal | null,
  run: string,
  request: RestartRequest & { runId: string },
): Promise<RunInfo> {
  if (ctx.key !== undefined) throw new Error("Only the run directory places a run");
  placeRun(ctx, request.runId);
  return runInstance(ctx, request.runId).restartHere(who, run, request);
}

export { HOST };
