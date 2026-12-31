// Runs a bundle of scripts in Workers of the host's Worker Loader (statewalker/statewalker-root#1143,
// points 2 and 11): each run in a Worker no other run uses meanwhile, which reaches no binding, no
// variable and no token of the host, and whose network is the host's. A run ends with its answer or
// its error, or by the time limit or a stop: its Worker is then given up, ended at once where the
// host can (CellB). Where it can't (workerd, Cloudflare), the code counts its steps (steps.ts), so
// that a loop without end fails instead of stopping the server, and a run given up ends at its next
// step.
//
// It knows no fragment: what it logs and how its runs are kept is its caller's.

import type { WorkerCode, WorkerLoader } from "@statewalker/core.sdk";
import {
  type Given,
  HARNESS_MODULE,
  type Harness,
  harness,
  located,
  type Outcome,
  type RunCalls,
  SCRIPTS_MODULE,
  type ScriptRequest,
} from "./harness.js";
import { countSteps, STEPS_MODULE, stepsModule } from "./steps.js";

/** The steps a run may take where the host can't end it: about a second of a loop that does nothing. */
export const MAX_STEPS = 1_000_000_000;
/** How long a Worker is kept for the next run, where the host can end it (ms). */
const IDLE = 60_000;

type Loaded = ReturnType<WorkerLoader["get"]>;
interface Lane {
  id: string;
  /** Its handle; let go of while it waits where the host ends no Worker: it would keep the object
   * that loaded it awake. Taken anew for each run. */
  worker?: Loaded;
  idle?: ReturnType<typeof setTimeout>;
}

/** The free Workers of a bundle, by its id: a Worker runs one script at a time. */
const free = new Map<string, Lane[]>();

export interface RunOf {
  loader: WorkerLoader;
  /** Names the bundle among all that the host loads: its owner's id and its version. */
  bundle: string;
  /** The bundle's code: a module whose `scripts` holds, by file, a function importing it. */
  code: () => Promise<string>;
  file: string;
  /** What the script is given, as JSON. */
  input?: string;
  /** Or the request it answers. */
  request?: ScriptRequest;
  /** What it answers is a data file. */
  makes?: boolean;
  /** How long it may take (ms). */
  time: number;
  calls: RunCalls;
  /** The project's variables. */
  given: Given;
}

export interface RunningScript {
  /** Its outcome, never a rejection; `stopped` when it was stopped. */
  done: Promise<Outcome & { stopped?: boolean }>;
  stop(): void;
}

/** Lets go of what came over RPC at once, not when it is collected: held, it keeps the Durable
 * Object from sleeping. */
const letGo = (held: object) => (held as Partial<Disposable>)[Symbol.dispose]?.();

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

function laneOf({ loader, bundle, code }: RunOf): Lane & { worker: Loaded } {
  const waiting = free.get(bundle)?.pop();
  clearTimeout(waiting?.idle);
  // a name used once: a Worker given up may still be running
  const id = waiting?.id ?? `${bundle}/${crypto.randomUUID()}`;
  const load = async (): Promise<WorkerCode> => {
    const text = await code();
    const counted = !worker.dispose;
    return {
      compatibilityDate: "2026-11-01",
      compatibilityFlags: ["nodejs_compat", "nodejs_compat_do_not_populate_process_env"],
      mainModule: HARNESS_MODULE,
      modules: {
        [HARNESS_MODULE]: harness(counted),
        [SCRIPTS_MODULE]: located(counted ? countSteps(text) : text),
        ...(counted && { [STEPS_MODULE]: stepsModule(MAX_STEPS) }),
      },
    };
  };
  const worker = loader.get(id, load);
  return { id, worker };
}

/** Ends what a Worker given up still does, where the host ends no Worker: its steps, all past the
 * limit from now on. */
async function endOf(worker: Loaded): Promise<void> {
  const entrypoint = worker.getEntrypoint() as unknown as Harness;
  try {
    await entrypoint.end();
  } catch {
    // it is gone already
  } finally {
    letGo(entrypoint);
  }
}

function release(bundle: string, lane: Lane): void {
  const lanes = free.get(bundle) ?? [];
  free.set(bundle, lanes);
  lanes.push(lane);
  if (!lane.worker?.dispose) {
    lane.worker = undefined;
    return;
  }
  lane.idle = setTimeout(() => {
    const at = lanes.indexOf(lane);
    if (at < 0) return;
    lanes.splice(at, 1);
    if (!lanes.length) free.delete(bundle);
    lane.worker?.dispose?.();
  }, IDLE);
}

/** Runs `file` of a bundle. */
export function runScript(run: RunOf): RunningScript {
  const lane = laneOf(run);
  const { worker } = lane;
  let end: (outcome: Outcome & { stopped?: boolean }) => void = () => {};
  let over = false;
  const ended = new Promise<Outcome & { stopped?: boolean }>((resolve) => {
    end = resolve;
  });
  const timer = setTimeout(
    () =>
      end({
        error: { message: `It took more than ${run.time / 1000} s, the most a run may take` },
      }),
    run.time,
  );
  // nothing a run given up still says is heard, nor does it change the data
  const live =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (over) throw new Error("This run is over");
      return call(...args);
    };
  const calls = Object.fromEntries(
    Object.entries(run.calls).map(([name, call]) => [name, live(call)]),
  ) as unknown as RunCalls;
  const its = (async (): Promise<Outcome & { well?: true }> => {
    const entrypoint = worker.getEntrypoint() as unknown as Harness;
    try {
      const told = await entrypoint.run(
        run.file,
        run.input,
        calls,
        run.given,
        run.request,
        run.makes,
      );
      const { answer, error, response, made } = told;
      letGo(told);
      return {
        ...(answer !== undefined && { answer }),
        ...(error && { error }),
        ...(response && { response }),
        ...(made && { made }),
        well: true,
      };
    } catch (e) {
      return { error: { message: messageOf(e) } };
    } finally {
      letGo(entrypoint);
    }
  })();
  const done = Promise.race([its, ended]).then((outcome) => {
    over = true;
    clearTimeout(timer);
    const { well, ...rest } = outcome as Outcome & { stopped?: boolean; well?: true };
    // one given up may still be in the middle of something: no other run gets it
    if (well) release(run.bundle, lane);
    else if (worker.dispose) worker.dispose();
    else void endOf(worker);
    return rest;
  });
  return { done, stop: () => end({ stopped: true }) };
}
