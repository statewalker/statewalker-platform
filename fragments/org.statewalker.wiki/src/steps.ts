// How far a question is, for who watches it: the wiki viewer asks with a key it listens to, and `ask`
// tells each step to that key, in the runtime only. Told to the listeners of the asking member alone: a
// key another one names takes nothing to them.

import type { Workspace } from "@statewalker/core.sdk";

/** A step of an answer: the search numbered `search`, from 1, for `words`; or the sections found so
 * far, given to the model. */
export type AskStep =
  | { step: "search"; search: number; words: string[] }
  | { step: "read"; search: number; sections: number };

type Listener = (step: AskStep) => void;
const listeners = new WeakMap<Workspace, Map<string, Listener>>();
const slot = (user: string, key: string) => JSON.stringify([user, key]);

/** Has `listener` told the steps of `user`'s question asked with `key`; answers what ends it. */
export function onSteps(workspace: Workspace, user: string, key: string, listener: Listener) {
  const all = listeners.get(workspace) ?? new Map<string, Listener>();
  listeners.set(workspace, all);
  all.set(slot(user, key), listener);
  return () => void all.delete(slot(user, key));
}

/** Tells a step to who listens. */
export const tellStep = (workspace: Workspace, user: string, key: string, step: AskStep) =>
  listeners.get(workspace)?.get(slot(user, key))?.(step);
