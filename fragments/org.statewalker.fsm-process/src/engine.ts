// PROTOTYPE: the stand-in engine of the FSM process fragment (statewalker-root#783). The real
// engine, `@statewalker/fsm-process.core`, is not on npm yet (#669); this file holds the subset
// of its `EngineApi` the explorer uses, over the fragment instance's kv, with the same types and
// acts, so #785 swaps it for the real one. Its two processes are fixed: `greet` ends at once,
// `review` waits on one request (`approved`).
//
// Who may do what (ADR fsm-process-engine-as-fragment, point 5): the engine owns no users or
// roles; the host's `AccessPolicy` answers from the caller's level on the app runtime.

import type { Kv } from "@statewalker/core.kernel";
import type {
  Actor,
  LibraryProcess,
  OpenRequest,
  RunInfo,
  RunInstance,
  RunListEntry,
  RunModel,
  RunStatus,
} from "./api.js";

export type { Actor, RunStatus };

/** As `@statewalker/fsm-process.core` names them (core/ports.ts). */
export type Act =
  | "process.start"
  | `process.start:${string}`
  | "process.publish"
  | "run.read"
  | "run.answer"
  | "run.debug"
  | "run.control"
  | "run.change"
  | "run.restore"
  | "run.migrate"
  | "run.cancel"
  | "run.terminate";

/** What an act is on. `owner` is the host's own lookup of the run's owner (the engine's target
 * names the run only). */
export type AccessTarget = { process?: string; run?: string; owner?: string };

export type AccessPolicy = { can(actor: Actor, act: Act, target: AccessTarget): boolean };

export type Level = "read" | "write" | "admin";

/** The acts each level grants: read reads; write also starts, answers and cancels its own runs;
 * admin does everything. A user with no level may do nothing. */
export function levelPolicy(levels: Readonly<Record<string, Level>>): AccessPolicy {
  return {
    can(actor, act, target) {
      const level = levels[actor.id];
      if (!level) return false;
      if (level === "admin") return true;
      if (act === "run.read") return true;
      if (level === "read") return false;
      if (act === "process.start" || act.startsWith("process.start:")) return true;
      if (act === "run.answer") return true;
      if (act === "run.cancel") return target.owner === actor.id;
      return false;
    },
  };
}

/** An act the policy refused. */
export class AccessRefused extends Error {
  constructor(actor: Actor, act: Act, target: AccessTarget) {
    super(`${actor.id} may not ${act}${target.run ? ` on ${target.run}` : ""}`);
    this.name = "AccessRefused";
  }
}

type Definition = {
  description: string;
  parameters: string[];
  /** The parameters a start must give (not empty). */
  required?: string[];
  /** The path a run waits at, and its request; none: it ends at once. */
  waits?: { path: string[]; request: Omit<OpenRequest, "surface" | "instance" | "visit"> };
};

const LIBRARY: Record<string, Definition> = {
  greet: { description: "Greets someone, then ends", parameters: ["name"] },
  review: {
    description: "Asks for an approval",
    parameters: ["title"],
    required: ["title"],
    waits: {
      path: ["review", "approve"],
      request: {
        state: "approve",
        key: "approved",
        kind: "confirm",
        message: "Approve this?",
      },
    },
  },
};

/** Every parameter of the library: the Start form's drafts (views.ts). A view type declares its
 * fields once, so a published process's new parameters need fields per view (#200). */
export const PARAMETERS = [...new Set(Object.values(LIBRARY).flatMap((d) => d.parameters))];

const hashOf = (name: string) => `${name}@1`;

type Stored = RunInfo & {
  params: Record<string, unknown>;
  instances: RunInstance[];
  requests: OpenRequest[];
  result?: unknown;
};

/** The explorer's engine API for one actor, over `kv` (keys `run/<id>`, `seq`). */
export function standInEngine(kv: Kv, policy: AccessPolicy, now: () => number = Date.now) {
  const check = (actor: Actor, act: Act, target: AccessTarget) => {
    if (!policy.can(actor, act, target)) throw new AccessRefused(actor, act, target);
  };
  const load = (run: string): Stored => {
    const stored = kv.get<Stored>(`run/${run}`);
    if (!stored) throw new RangeError(`No run ${run}`);
    return stored;
  };
  const targetOf = (r: Stored): AccessTarget => ({ run: r.run, owner: r.owner.id });
  const info = ({ params, instances, requests, result, ...run }: Stored): RunInfo => run;
  const save = (r: Stored) => kv.put(`run/${r.run}`, r);
  const end = (r: Stored, status: RunStatus) => {
    Object.assign(r, { status, live: false, endedAt: now(), requests: [] });
    for (const i of r.instances) Object.assign(i, { status, path: [] });
  };

  return {
    processes(actor: Actor): LibraryProcess[] {
      return Object.entries(LIBRARY)
        .filter(([name]) => policy.can(actor, "process.start", { process: name }))
        .map(([name, d]) => ({
          name,
          hash: hashOf(name),
          hashes: [hashOf(name)],
          version: 1,
          description: d.description,
          parameters: d.parameters,
          required: d.required ?? [],
        }));
    },

    start(actor: Actor, process: string, params: Record<string, unknown> = {}): RunInfo {
      check(actor, "process.start", { process });
      const d = LIBRARY[process];
      if (!d) throw new RangeError(`No process ${process}`);
      for (const p of d.required ?? [])
        if (String(params[p] ?? "").trim() === "")
          throw new RangeError(`${process}: ${p} is required`);
      const seq = (kv.get<number>("seq") ?? 0) + 1;
      kv.put("seq", seq);
      const run = `r${String(seq).padStart(4, "0")}`;
      const r: Stored = {
        run,
        process,
        hash: hashOf(process),
        owner: actor,
        status: "running",
        startedAt: now(),
        live: true,
        params,
        instances: [
          {
            instance: "root",
            process,
            hash: hashOf(process),
            status: "running",
            path: d.waits?.path ?? [process],
          },
        ],
        requests: d.waits
          ? [
              {
                ...d.waits.request,
                instance: "root",
                visit: 1,
                surface: `${run}/root/${d.waits.request.state}`,
              },
            ]
          : [],
      };
      if (!d.waits) end(r, "completed");
      save(r);
      return info(r);
    },

    runs(actor: Actor): RunListEntry[] {
      return kv
        .list("run/")
        .map(([, v]) => v as Stored)
        .filter((r) => policy.can(actor, "run.read", targetOf(r)))
        .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0) || (a.run < b.run ? 1 : -1))
        .map((r) => ({ ...info(r), requests: r.requests }));
    },

    run(actor: Actor, run: string): RunModel {
      const r = load(run);
      check(actor, "run.read", targetOf(r));
      return { run: info(r), instances: r.instances, requests: r.requests };
    },

    answer(actor: Actor, run: string, key: string, value: unknown): RunInfo {
      const r = load(run);
      check(actor, "run.answer", targetOf(r));
      if (!r.requests.some((q) => q.key === key)) throw new RangeError(`No request ${key}`);
      r.result = value;
      end(r, "completed");
      save(r);
      return info(r);
    },

    /** Declines a request with a reason: the process goes on as it handles a decline (the
     * stand-in's end). */
    decline(actor: Actor, run: string, key: string, reason: string): RunInfo {
      const r = load(run);
      check(actor, "run.answer", targetOf(r));
      if (!r.requests.some((q) => q.key === key)) throw new RangeError(`No request ${key}`);
      if (!reason.trim()) throw new RangeError("A decline needs a reason");
      r.result = { declined: reason.trim() };
      end(r, "completed");
      save(r);
      return info(r);
    },

    terminate(actor: Actor, run: string): RunInfo {
      const r = load(run);
      check(actor, "run.terminate", targetOf(r));
      if (r.live) end(r, "terminated");
      save(r);
      return info(r);
    },

    cancel(actor: Actor, run: string): RunInfo {
      const r = load(run);
      check(actor, "run.cancel", targetOf(r));
      if (r.live) end(r, "cancelled");
      save(r);
      return info(r);
    },
  };
}
