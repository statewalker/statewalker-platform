// The fragment's own adapter, `Engine` (ADR fragment-declaration-api): the only gateway of its
// commands, views and runtime half to its server part (statewalker-root#792). It first tells the
// instance which library set its app runtime runs (the fragment's setting `library`, which an
// application sets: "apps" by default, "examples" in the examples application) and which adapter
// its agent states run on (`agents`: "scripted" by default, "model", statewalker-root#789), once
// per workspace, then serves every call with that set's processes. The server part grants by the
// principal each call names (`who`, the one the runtime half resolved, members.ts). An act that
// moves the runs announces `RunsChanged`, with the run it moved (`movedRun`), so every view of the
// fragment reloads, but a run's debugger only for its own run (`ItsRunChanged`, #554), and its job
// index and request views follow (jobs.ts, requests.ts).

import { type AdapterLink, adapter, type Workspace } from "@statewalker/core.sdk";
import { type DebuggerTarget, Engine, type EngineApi, RunsChanged } from "./api.js";
import type { server } from "./server.js";

export type Settings = { library: string; agents: string; notify: string };

/** The methods that move the runs: each announces `RunsChanged` once it answers. */
const MOVES = new Set<string>([
  "start",
  "answer",
  "decline",
  "cancel",
  "terminate",
  "importRun",
  "debugAct",
  "debugControl",
]);

/** The run an act moved, which its `RunsChanged` names: a start's or an import's new run, a
 * debugger act's target run (or the run it started), else the run the method takes after its
 * member (`answer`, `decline`, `cancel`, `terminate`). None: a change of every run. */
export function movedRun(method: string, args: unknown[], result: unknown): string | undefined {
  const named = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  switch (method) {
    case "start":
    case "importRun":
      return named((result as { run?: unknown } | undefined)?.run);
    case "debugAct": {
      const target = args[1] as DebuggerTarget;
      return "run" in target
        ? named(target.run)
        : named((result as { started?: unknown } | undefined)?.started);
    }
    default:
      return named(args[1]);
  }
}

const told = new WeakMap<Workspace, Promise<unknown>>();

/** Tells the instance its library set and agents adapter, once per workspace. */
function tell(f: AdapterLink<typeof server, Settings>): Promise<unknown> {
  let telling = told.get(f.workspace);
  if (!telling) {
    // the runtime's own configuration of its instance, whoever calls first
    const { server } = f.asRuntime();
    telling = Promise.all([
      f.setting("library").then((library) => server.useLibrary(String(library ?? "apps"))),
      f.setting("agents").then((agents) => server.useAgents(String(agents ?? "scripted"))),
    ]);
    telling.catch(() => told.delete(f.workspace));
    told.set(f.workspace, telling);
  }
  return telling;
}

export const engine = adapter<EngineApi, typeof server, Settings>(
  Engine,
  (f) =>
    // not the RPC link itself: an `await` would take its `then` for a server method
    new Proxy({} as EngineApi, {
      get: (_, method) =>
        method === "then" || typeof method !== "string"
          ? undefined
          : async (...args: unknown[]) => {
              await tell(f);
              const call = Reflect.get(f.server, method) as (...a: unknown[]) => Promise<unknown>;
              const result = await call(...args);
              if (MOVES.has(method)) {
                const run = movedRun(method, args, result);
                await f.publish(RunsChanged, run ? { run } : {});
              }
              return result;
            },
    }),
);
