// The debugger's run model built from a run's history and its processes' charts
// (statewalker/statewalker-platform#483): `start` entries make the instances, `step` entries the
// steps, `write` entries add their variable changes to the instance's last step, and `end` entries
// mark how an instance ended. The engine's paths start with the process root; the model's start
// below it, as the debugger shows them.

import type { HistoryEntry, ProcessState } from "@statewalker/fsm.process";
import { stampTime } from "@statewalker/fsm.process";
import type {
  Actor,
  Change,
  Data,
  EventInfo,
  Instance,
  ProcessNode,
  Run,
  Step,
} from "./debug-run.js";

/** A process of the run: its chart. */
export type RunDefinition = { chart: ProcessState };

const actorOfKind = (kind: unknown): Actor =>
  kind === "person" ? "user" : kind === "agent" ? "agent" : "system";

/** A chart's state as a node of the debugger's state tree. */
export function nodeOf(state: ProcessState, label = state.key): ProcessNode {
  const events: Record<string, EventInfo> = {};
  for (const [name, e] of Object.entries(state.events ?? {})) {
    events[name] =
      typeof e === "string"
        ? { trigger: e }
        : {
            trigger: e.description,
            ...(e.source ? { source: e.source } : {}),
            ...(e.condition ? { condition: e.condition } : {}),
            ...(e.label ? { label: e.label } : {}),
          };
  }
  const actor: Actor | undefined = state.agent
    ? "agent"
    : Object.keys(state.asks ?? {}).length
      ? "user"
      : undefined;
  return {
    key: state.key,
    label,
    ...(actor ? { actor } : {}),
    ...(state.description ? { summary: state.description } : {}),
    ...(state.outcome ? { goal: state.outcome } : {}),
    ...(Object.keys(events).length ? { events } : {}),
    ...(state.spawns?.[0]?.process ? { spawns: state.spawns[0].process } : {}),
    ...(state.states?.length ? { children: state.states.map((s) => nodeOf(s)) } : {}),
    ...(state.transitions?.length ? { transitions: state.transitions } : {}),
  };
}

/** The path below the process root. */
const below = (path: string[]) => path.slice(1);

/** Builds the model of run `id` from its history `entries` (in stamp order) and the charts of its
 * processes, by process name. */
export function runOf(
  id: string,
  label: string,
  entries: HistoryEntry[],
  definitions: Record<string, RunDefinition>,
): Run {
  const defs: Record<string, ProcessNode> = {};
  for (const [name, { chart }] of Object.entries(definitions)) defs[name] = nodeOf(chart, name);
  const instances: Record<string, Instance> = {};
  const steps: Step[] = [];
  const data: Record<string, Data> = {};
  const lastOf = new Map<string, Step>();
  let t0: number | undefined;
  let root = "root";

  const change = (instance: string, set: Data = {}, unset: string[] = []): Change[] => {
    const own = data[instance] ?? {};
    const out: Change[] = [];
    for (const [key, after] of Object.entries(set)) out.push({ key, before: own[key], after });
    for (const key of unset) out.push({ key, before: own[key], after: undefined });
    const next = { ...own };
    for (const c of out) {
      if (c.after === undefined) delete next[c.key];
      else next[c.key] = c.after;
    }
    data[instance] = next;
    return out;
  };

  for (const e of entries) {
    if (e.type === "start") {
      const parentStep = e.parent ? lastOf.get(e.parent.instance) : undefined;
      const at = parentStep?.index ?? Math.max(steps.length - 1, 0);
      if (!e.parent) root = e.instance;
      instances[e.instance] = {
        id: e.instance,
        def: e.process,
        ...(e.item !== undefined ? { item: String(e.item) } : {}),
        ...(e.parent ? { parent: e.parent.instance, spawnedIn: e.parent.state } : {}),
        spawnedAt: at,
        endedAt: at,
        vars: e.variables ?? {},
      };
      data[e.instance] = { ...(e.variables ?? {}) };
      parentStep?.spawned.push(e.instance);
    } else if (e.type === "step") {
      const time = stampTime(e.stamp);
      t0 ??= time;
      const from = below(e.from);
      const to = below(e.to);
      // the states kept: the common prefix, up to the first state the step entered anew
      let common = 0;
      while (
        common < from.length &&
        common < to.length &&
        from[common] === to[common] &&
        !((to[common] as string) in (e.visits ?? {}))
      )
        common++;
      const step: Step = {
        index: steps.length,
        stamp: e.stamp,
        at: time - t0,
        instance: e.instance,
        event: e.event,
        actor: e.actor ? actorOfKind(e.actor.kind) : "system",
        from,
        to,
        exited: from.slice(common).reverse(),
        entered: to.slice(common),
        changes: change(e.instance, e.variables?.set, e.variables?.unset),
        ...(e.source !== "trigger" && e.source !== "start" ? { note: e.source } : {}),
        spawned: [],
      };
      steps.push(step);
      lastOf.set(e.instance, step);
      const inst = instances[e.instance];
      if (inst) inst.endedAt = step.index;
    } else if (e.type === "write" && e.variables) {
      const step = lastOf.get(e.instance);
      const changes = change(e.instance, e.variables.set, e.variables.unset);
      step?.changes.push(...changes);
    } else if (e.type === "end") {
      const inst = instances[e.instance];
      if (inst) inst.ended = e.status;
    }
  }
  return {
    id,
    label,
    defs,
    root,
    instances,
    steps,
    duration: steps.at(-1)?.at ?? 0,
  };
}
