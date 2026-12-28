// The debugger of one run, as the process debugger prototype's variant F
// (statewalker/statewalker-platform#483). It is one view: the flame tracks, the States view and
// the event log, and the debug panel. The view object holds the debug session: the cursor (a step
// of the run, -1 before the first), the instance and the state picked, the breakpoints and the
// watches. Its `load` reads the run's model from the server half (debug-model.ts) and derives what
// the page shows: whether it runs or why it stopped, and the watches' values at the cursor. Its
// actions move the session as F's session does. On a live run at its live edge they drive the
// engine's Run control instead, and the breakpoints are the engine's too. An owner's, as every
// debugger: opened from a run's Debug.

import { type Ctx, viewType } from "@statewalker/core.sdk";
import type { View } from "@statewalker/core.sdk/views";
import {
  DEBUG_COMPONENT,
  DEBUG_TYPE,
  type DebugControl,
  Engine,
  viewPrefixes as P,
  RUN_TYPE,
} from "./api.js";
import { ItsRunChanged } from "./changes.js";
import {
  type DebugBreakpoint,
  type Evaluate,
  firstHit,
  type Run,
  type Snapshot,
  type StepMode,
  snapshotAt,
  snapshotsOf,
  stepTarget,
} from "./debug-run.js";
import { callerOf, onRun } from "./members.js";
import { loadAs, openFor, viewIds } from "./views.js";

const part = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

/** The id of `user`'s debugger of `run`. */
export const debugViewId = (user: string, run: string) => `${P.debugger}${part(user)}-${part(run)}`;

/** Opens the debugger of `run` for the caller of `scope`; resolves its id. */
export async function openRunDebugger(scope: Ctx, run: string): Promise<string> {
  await onRun(scope.get(Engine), scope.workspace, callerOf(scope), run);
  return openFor(scope, DEBUG_TYPE, (u) => debugViewId(u, run), { run });
}

/** What a watch reads: the instance's variables by name, as the engine's watches also see them
 * (`variables`, and the instance, its process and its active state). */
function watchContext(run: Run, snapshot: Snapshot, instance: string) {
  const path = snapshot.paths[instance] ?? [];
  const data = snapshot.data[instance] ?? {};
  return {
    instance,
    process: run.instances[instance]?.def,
    path,
    state: path.at(-1) ?? "",
    variables: data,
    ...data,
  };
}

/** Breakpoints' conditions, evaluated by the server part, each on the instance its step moved. One
 * that cannot be evaluated counts as a hit. */
const conditionsOf =
  (scope: Ctx, run: string): Evaluate =>
  async (asked) => {
    const engine = scope.get(Engine);
    const who = await onRun(engine, scope.workspace, callerOf(scope), run);
    const evaluated = await engine.evaluate(
      who,
      asked.map(({ condition, data }) => ({
        expression: condition,
        context: { variables: data, ...data },
      })),
    );
    return evaluated.map((e) => "error" in e || Boolean(e.value));
  };

/** The engine's breakpoints for the debugger's own. */
const engineBreakpoints = (
  list: DebugBreakpoint[],
): Extract<DebugControl, { act: "breakpoints" }> => ({
  act: "breakpoints",
  breakpoints: list.map((b) => ({
    id: b.id,
    kind: b.kind,
    ...(b.kind === "spawn" ? { child: b.target } : { process: b.def }),
    ...(b.kind === "state" ? { state: b.target } : {}),
    ...(b.kind === "event" ? { event: b.target } : {}),
    ...(b.condition.trim() ? { condition: b.condition } : {}),
    enabled: b.enabled,
  })),
});

/** The session the view object holds, and what its load derived. */
type Session = {
  run: Run | null;
  live: boolean;
  cursor: number;
  following: boolean;
  running: boolean;
  stopReason: string;
  pinned: string | null;
  selectedPath: string[] | null;
  breakpoints: DebugBreakpoint[];
  watches: string[];
};

const sessionOf = (view: View) => view.data as unknown as Session;

/** The instance the bottom panels show: the one picked, else the one the cursor's step moved. */
const focusOf = (s: Session, run: Run) =>
  s.pinned ?? (s.cursor < 0 ? run.root : (run.steps[s.cursor]?.instance ?? run.root));

const atEdge = (s: Session, run: Run) => s.cursor === run.steps.length - 1;

let breakpointIds = 0;

function debugViewType() {
  /** Runs a live act of the run, its refusal in the view's status. */
  const control = async (object: View, scope: Ctx, act: DebugControl) => {
    const run = String(object.params.run);
    const who = await onRun(scope.get(Engine), scope.workspace, callerOf(scope), run);
    // the engine's act announces RunsChanged (link.ts): this view and the run's reload
    await scope.get(Engine).debugControl(who, run, act);
  };

  /** Moves the cursor to `target`, stopping on the first breakpoint on the way (F's moveTo). */
  const moveTo = async (
    s: Session,
    run: Run,
    target: number,
    reason: string,
    evaluate: Evaluate,
  ) => {
    const dir = Math.sign(target - s.cursor);
    const steps: number[] = [];
    for (let i = s.cursor + dir; dir !== 0 && i !== target + dir && i >= 0; i += dir) steps.push(i);
    // a step to where it stands says the breakpoint there again
    if (dir === 0 && target >= 0) steps.push(target);
    const hit = await firstHit(run, s.breakpoints, steps, evaluate);
    s.cursor = hit?.step ?? target;
    s.stopReason = hit
      ? `breakpoint: ${hit.bp.kind} ${hit.bp.target}`
      : target === run.steps.length - 1
        ? "end"
        : reason;
  };

  /** An action on the session: `act` changes it, then the view loads again. A refusal shows in
   * the view's status. */
  const sessionAction =
    (
      act: (
        s: Session,
        run: Run,
        input: Record<string, unknown>,
        object: View,
        scope: Ctx,
      ) => unknown,
    ) =>
    async ({
      object,
      input,
      ctx: scope,
    }: {
      object: View;
      input: Record<string, unknown>;
      ctx: Ctx;
    }) => {
      const s = sessionOf(object);
      try {
        if (s.run) await act(s, s.run, input, object, scope);
        object.data.status = "";
      } catch (e) {
        object.data.status = e instanceof Error ? e.message : String(e);
      }
    };

  const step = (mode: StepMode) =>
    sessionAction(async (s, run, _input, object, scope) => {
      if (s.live && atEdge(s, run)) {
        s.following = true;
        s.stopReason = `step ${mode}`;
        await control(object, scope, { act: "step", kind: mode });
        return;
      }
      s.following = false;
      await moveTo(
        s,
        run,
        stepTarget(run, snapshotsOf(run), s.cursor, focusOf(s, run), mode),
        `step ${mode}`,
        conditionsOf(scope, String(object.params.run)),
      );
    });

  /** Changes the breakpoints, and the engine's while the run is live. */
  const setBreakpoints = async (s: Session, list: DebugBreakpoint[], object: View, scope: Ctx) => {
    s.breakpoints = list;
    if (s.live) await control(object, scope, engineBreakpoints(list));
  };

  return viewType({
    type: DEBUG_TYPE,
    title: "Debugger",
    icon: "eye",
    on: [ItsRunChanged],
    data: [
      "title",
      "labels",
      "status",
      "refused",
      "run",
      "live",
      "cursor",
      "following",
      "running",
      "stopReason",
      "pinned",
      "selectedPath",
      "breakpoints",
      "watches",
      "watchValues",
      "held",
    ],
    async load(object, scope) {
      const { workspace } = scope;
      const debugger_ = await scope.t("debug.title", "Debugger");
      const run = String(object.params.run);
      object.data.labels = { title: debugger_ };
      object.data.title ??= `${debugger_} · ${run}`;
      object.data.status ??= "";
      object.data.breakpoints ??= [];
      object.data.watches ??= [];
      object.data.pinned ??= null;
      object.data.selectedPath ??= null;
      await loadAs(object, scope, { run: null, watchValues: [], held: [] }, async (member) => {
        const who = await onRun(scope.get(Engine), workspace, member, run);
        const read = await scope.get(Engine).debugRun(who, run);
        const s = sessionOf(object);
        const model = read.model;
        const last = model.steps.length - 1;
        const first = s.run === null || s.run === undefined;
        object.data.title = `${debugger_} · ${model.label}`;
        s.run = model;
        s.live = read.live;
        // a live run is followed from its live edge; a recorded one starts before its first step
        if (first) {
          s.following = read.live;
          s.cursor = read.live ? last : -1;
          s.stopReason = read.live ? "running" : "not started";
        }
        if (s.following) s.cursor = last;
        s.cursor = Math.min(s.cursor, last);
        // the proposals the engine holds (a paused live run): released one by one
        object.data.held = (read.control?.held ?? []).map(({ id, instance, event, source }) => ({
          id,
          instance,
          event,
          source,
        }));
        // the engine's state is the cursor's only at the live edge: a cursor moved back is paused
        if (read.live && !s.following) s.running = false;
        else if (read.live) {
          const c = read.control;
          s.running = c?.status === "running";
          if (c && c.status !== "running")
            s.stopReason = c.stopped
              ? c.stopped.reason === "breakpoint"
                ? `breakpoint: ${c.stopped.description ?? c.stopped.breakpoint ?? ""}`
                : (c.stopped.description ?? c.stopped.reason)
              : c.held.length
                ? "held"
                : s.stopReason;
          else if (c) s.stopReason = "running";
        } else {
          s.running = false;
          if (s.following) {
            s.following = false;
            s.stopReason = "end";
          }
        }
        // the watches, evaluated at the cursor in the focused instance
        const snapshot = snapshotAt(model, snapshotsOf(model), s.cursor);
        const focus = focusOf(s, model);
        const context = watchContext(model, snapshot, focus);
        const watched = s.watches.map((expression) => ({ expression, context }));
        const values = watched.length ? await scope.get(Engine).evaluate(who, watched) : [];
        object.data.watchValues = watched.map(({ expression }, i) => ({
          expression,
          ...values[i],
        }));
      });
    },
    components: () => [{ id: "root", component: DEBUG_COMPONENT }],
    actions: {
      stepInto: step("into"),
      stepOver: step("over"),
      stepOut: step("out"),
      stepBack: sessionAction((s) => {
        Object.assign(s, {
          following: false,
          cursor: Math.max(-1, s.cursor - 1),
          stopReason: "step back",
        });
      }),
      /** `input.step`: the step to show (-1: before the first). */
      jumpTo: sessionAction((s, run, input) => {
        const i = Number(input.step);
        Object.assign(s, {
          following: false,
          cursor: Math.max(-1, Math.min(Number.isFinite(i) ? i : -1, run.steps.length - 1)),
          stopReason: "jump",
        });
      }),
      restart: sessionAction((s) => {
        Object.assign(s, {
          following: false,
          cursor: -1,
          stopReason: "not started",
          pinned: null,
          selectedPath: null,
        });
      }),
      continue: sessionAction(async (s, run, _input, object, scope) => {
        if (s.live) {
          Object.assign(s, {
            following: true,
            cursor: run.steps.length - 1,
            stopReason: "running",
          });
          await control(object, scope, { act: "continue" });
          return;
        }
        // a recorded run plays on to the next breakpoint, or to its end
        await moveTo(
          s,
          run,
          run.steps.length - 1,
          "end",
          conditionsOf(scope, String(object.params.run)),
        );
      }),
      pause: sessionAction(async (s, _run, _input, object, scope) => {
        if (s.live) await control(object, scope, { act: "pause" });
        s.stopReason = "pause";
      }),
      /** `input.instance`: the process the panels show; none follows the execution. */
      pin: sessionAction((s, _run, input) => {
        s.pinned = typeof input.instance === "string" && input.instance ? input.instance : null;
        s.selectedPath = null;
      }),
      /** `input.instance` and `input.path`: a state of an instance; no path picks the process. */
      select: sessionAction((s, _run, input) => {
        const path = Array.isArray(input.path) ? input.path.map(String) : [];
        s.pinned = String(input.instance);
        s.selectedPath = path.length ? path : null;
      }),
      /** `input.kind`, `input.def`, `input.target`: adds the breakpoint, or removes it. */
      toggleBreakpoint: sessionAction(async (s, _run, input, object, scope) => {
        const kind = input.kind as DebugBreakpoint["kind"];
        const def = String(input.def);
        const target = String(input.target);
        const found = s.breakpoints.find(
          (b) => b.kind === kind && b.def === def && b.target === target,
        );
        await setBreakpoints(
          s,
          found
            ? s.breakpoints.filter((b) => b !== found)
            : [
                ...s.breakpoints,
                {
                  id: `bp${Date.now().toString(36)}${++breakpointIds}`,
                  kind,
                  def,
                  target,
                  condition: "",
                  enabled: true,
                },
              ],
          object,
          scope,
        );
      }),
      /** `input.id`, and `condition` or `enabled`. */
      updateBreakpoint: sessionAction(async (s, _run, input, object, scope) => {
        const patch = {
          ...(typeof input.condition === "string" ? { condition: input.condition } : {}),
          ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
        };
        await setBreakpoints(
          s,
          s.breakpoints.map((b) => (b.id === input.id ? { ...b, ...patch } : b)),
          object,
          scope,
        );
      }),
      removeBreakpoint: sessionAction(async (s, _run, input, object, scope) => {
        await setBreakpoints(
          s,
          s.breakpoints.filter((b) => b.id !== input.id),
          object,
          scope,
        );
      }),
      /** `input.expression`: watched in the focused process. */
      addWatch: sessionAction((s, _run, input) => {
        const expression = String(input.expression ?? "").trim();
        if (expression) s.watches = [...s.watches, expression];
      }),
      /** `input.index`: the watch to remove. */
      removeWatch: sessionAction((s, _run, input) => {
        s.watches = s.watches.filter((_, i) => i !== Number(input.index));
      }),
      /** `input.event` and `input.instance`: commits an event no trigger proposed (a live run). */
      force: sessionAction(async (_s, _run, input, object, scope) => {
        await control(object, scope, {
          act: "force",
          event: String(input.event),
          instance: String(input.instance),
        });
      }),
      /** `input.instance`: lets its held proposal through, one step. */
      release: sessionAction(async (s, _run, input, object, scope) => {
        s.following = true;
        await control(object, scope, { act: "step", instance: String(input.instance) });
      }),
      /** The UI the run shows its people (its requests and forms), in a tab of its own. */
      processUi: sessionAction(async (_s, _run, _input, object, scope) => {
        const run = String(object.params.run);
        await openFor(scope, RUN_TYPE, (u) => viewIds.run(u, run), { run });
      }),
    },
  });
}

export const debugView = debugViewType();
