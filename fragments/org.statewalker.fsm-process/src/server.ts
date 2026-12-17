// The FSM process fragment's server half: the engine of this app runtime, in the fragment's
// instance (one per app runtime, ADR fsm-process-engine-as-fragment point 2). Only the app
// runtime calls it, so the caller it names (`who`) is the one the runtime authorized; the
// policy grants by that caller's level (point 5).

import { defineServer, type FragmentLink, type Principal } from "@statewalker/core.kernel";
import { type Actor, levelPolicy, standInEngine } from "./engine.js";

const engineFor = (kv: Parameters<typeof standInEngine>[0], who: Principal) => {
  const actor: Actor = { kind: "person", id: who.user };
  return { actor, engine: standInEngine(kv, levelPolicy({ [who.user]: who.level })) };
};

export const server = defineServer({
  processes: ({ kv }, who: Principal) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.processes(actor);
  },
  start: ({ kv }, who: Principal, process: string, params?: Record<string, unknown>) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.start(actor, process, params);
  },
  runs: ({ kv }, who: Principal) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.runs(actor);
  },
  run: ({ kv }, who: Principal, run: string) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.run(actor, run);
  },
  answer: ({ kv }, who: Principal, run: string, key: string, value: unknown) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.answer(actor, run, key, value);
  },
  decline: ({ kv }, who: Principal, run: string, key: string, reason: string) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.decline(actor, run, key, reason);
  },
  terminate: ({ kv }, who: Principal, run: string) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.terminate(actor, run);
  },
  cancel: ({ kv }, who: Principal, run: string) => {
    const { actor, engine } = engineFor(kv, who);
    return engine.cancel(actor, run);
  },
});

export type Link = FragmentLink<typeof server>;
