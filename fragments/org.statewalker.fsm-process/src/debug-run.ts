// The debugger's run model (statewalker/statewalker-platform#483), as the process debugger
// prototype's variant F draws it: a run's process definitions as state trees, its instances, and
// its steps in the order they happened. Each step is one event that moved one instance's active
// path and changed its data. The server half builds it from the run's history (debug-model.ts);
// the page draws it. Both fold it into snapshots, step through it and match breakpoints with the
// functions below. Plain data and pure functions, with no engine import, so the page can use them.

/** Who moved a step, or who a state waits for. */
export type Actor = "system" | "agent" | "tool" | "user";

/** Why an event is proposed. */
export interface EventInfo {
  source?: string;
  trigger?: string;
  condition?: string;
  label?: string;
}

/** A process definition as a tree of states. A composite's `transitions` are [from, event, to],
 * with "" for its initial and final pseudo-states. */
export interface ProcessNode {
  key: string;
  label: string;
  actor?: Actor;
  /** What the state does. */
  summary?: string;
  /** What it achieves. */
  goal?: string;
  events?: Record<string, EventInfo>;
  /** The child process this state spawns (its definition's key), which it waits for. */
  spawns?: string;
  children?: ProcessNode[];
  transitions?: [string, string, string][];
}

export type Data = Record<string, unknown>;

/** One process instance of the run. */
export interface Instance {
  /** The engine's instance path: `root`, `root.1`, … */
  id: string;
  /** Its definition: a key of {@link Run.defs}. */
  def: string;
  item?: string;
  parent?: string;
  /** The parent's state that spawned it. */
  spawnedIn?: string;
  /** The step that spawned it (the root: its first step). */
  spawnedAt: number;
  /** Its last step. It finished there when it ended. */
  endedAt: number;
  /** Its variables when it started. */
  vars: Data;
  /** How it ended, once it did. */
  ended?: "completed" | "failed" | "cancelled" | "terminated";
}

export interface Change {
  key: string;
  before: unknown;
  after: unknown;
}

/** One event of one instance. Paths are below the process root; [] = not started or finished. */
export interface Step {
  index: number;
  /** The history entry's stamp (what the engine's cursor names). */
  stamp: string;
  /** Milliseconds since the run started. */
  at: number;
  instance: string;
  event: string;
  actor: Actor;
  from: string[];
  to: string[];
  exited: string[];
  entered: string[];
  changes: Change[];
  note?: string;
  /** Instances this step spawned. */
  spawned: string[];
}

export interface Run {
  id: string;
  label: string;
  defs: Record<string, ProcessNode>;
  /** The root instance's id. */
  root: string;
  instances: Record<string, Instance>;
  steps: Step[];
  /** Milliseconds from the first step to the last. */
  duration: number;
}

/** Every instance's active path and data. */
export interface Snapshot {
  paths: Record<string, string[]>;
  data: Record<string, Data>;
}

/** A breakpoint as the debugger shows it: on entering a state, on an event, or on a spawn of a
 * child process (`def` is then `*` and `target` the child's definition). */
export interface DebugBreakpoint {
  id: string;
  kind: "state" | "event" | "spawn";
  def: string;
  target: string;
  condition: string;
  enabled: boolean;
}

export type StepMode = "into" | "over" | "out";

/** Whether an instance exists at step `i` (-1: before the first step, only the root). */
export const alive = (run: Run, inst: Instance, i: number) =>
  inst.spawnedAt <= i || (i < 0 && inst.id === run.root);

/** The snapshot before the first step: the root alone, not started. */
export function initialSnapshot(run: Run): Snapshot {
  const root = run.instances[run.root];
  return { paths: { [run.root]: [] }, data: { [run.root]: root?.vars ?? {} } };
}

/** The snapshot after each step. Each one shares the paths and data of the instances its step
 * left as they were with the one before. */
export function snapshotsOf(run: Run): Snapshot[] {
  const out: Snapshot[] = [];
  let paths = initialSnapshot(run).paths;
  let data = initialSnapshot(run).data;
  for (const step of run.steps) {
    paths = { ...paths, [step.instance]: step.to };
    let own = data[step.instance] ?? run.instances[step.instance]?.vars ?? {};
    if (step.changes.length) {
      own = { ...own };
      for (const c of step.changes) {
        if (c.after === undefined) delete own[c.key];
        else own[c.key] = c.after;
      }
    }
    data = { ...data, [step.instance]: own };
    for (const id of step.spawned) {
      paths[id] ??= [];
      data[id] ??= run.instances[id]?.vars ?? {};
    }
    out.push({ paths, data });
  }
  return out;
}

/** The snapshot at `i` (-1: before the first step). */
export const snapshotAt = (run: Run, snapshots: Snapshot[], i: number): Snapshot =>
  i < 0 ? initialSnapshot(run) : (snapshots[i] ?? initialSnapshot(run));

/** Where a step command lands for instance `focus`, breakpoints aside. Into: the next event of any
 * process. Over: the next event of the focused process (its children's are stepped over). Out:
 * until the focused process leaves its parent state, or finishes. */
export function stepTarget(
  run: Run,
  snapshots: Snapshot[],
  cursor: number,
  focus: string,
  mode: StepMode,
): number {
  const last = run.steps.length - 1;
  const path = snapshotAt(run, snapshots, cursor).paths[focus] ?? [];
  const depth = path.length;
  if (mode === "into" || depth === 0) return Math.min(cursor + 1, last);
  for (let i = cursor + 1; i <= last; i++) {
    const s = run.steps[i] as Step;
    if (s.instance !== focus) continue;
    if (s.to.length === 0) return i;
    if (mode === "over") return i;
    if (mode === "out" && depth > 1 && s.exited.includes(path[depth - 2] as string)) return i;
  }
  return Math.min(cursor + 1, last);
}

/** Whether step `i` is one `bp` stops at, its condition aside. */
export function breakpointHit(run: Run, i: number, bp: DebugBreakpoint): boolean {
  const step = run.steps[i];
  if (!step || !bp.enabled) return false;
  const def = run.instances[step.instance]?.def;
  if (bp.kind === "spawn") return step.spawned.some((id) => run.instances[id]?.def === bp.target);
  if (def !== bp.def) return false;
  return bp.kind === "event" ? step.event === bp.target : step.entered.includes(bp.target);
}

/** The first breakpoint step `i` hits, conditions aside. */
export const hitAt = (run: Run, breakpoints: DebugBreakpoint[], i: number) =>
  breakpoints.find((bp) => breakpointHit(run, i, bp));

/** Evaluates breakpoints' conditions, each over its instance's data: whether each holds. */
export type Evaluate = (asked: { condition: string; data: Data }[]) => Promise<boolean[]>;

/** How many conditions are asked for at once: a breakpoint may be passed a thousand times, and most
 * walks stop early. */
const AT_ONCE = 16;

/** The first of `steps` a breakpoint stops at, its condition holding, and that breakpoint. */
export async function firstHit(
  run: Run,
  breakpoints: DebugBreakpoint[],
  steps: number[],
  evaluate: Evaluate,
): Promise<{ step: number; bp: DebugBreakpoint } | undefined> {
  const hits = steps.flatMap((step) =>
    breakpoints.filter((bp) => breakpointHit(run, step, bp)).map((bp) => ({ step, bp })),
  );
  if (!hits.some(({ bp }) => bp.condition.trim())) return hits[0];
  const snapshots = snapshotsOf(run);
  for (let from = 0; from < hits.length; from += AT_ONCE) {
    const some = hits.slice(from, from + AT_ONCE);
    const asked = some.filter(({ bp }) => bp.condition.trim());
    const held = asked.length
      ? await evaluate(
          asked.map(({ step, bp }) => ({
            condition: bp.condition,
            data: snapshots[step]?.data[run.steps[step]?.instance ?? ""] ?? {},
          })),
        )
      : [];
    const hit = some.find((h) => !h.bp.condition.trim() || held[asked.indexOf(h)]);
    if (hit) return hit;
  }
  return undefined;
}
