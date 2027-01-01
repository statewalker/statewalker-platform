// Whose sessions a call works on, and which of their turns were stopped.

import type { CommandScope, Workspace } from "@statewalker/core.sdk";

/** Whose sessions a command works on: its caller's. The runtime's own work (no caller: an
 * in-process call) has its own, "". */
export const whose = (scope: CommandScope): string =>
  scope.caller ? (scope.runtime.principal().user ?? "") : "";

/** The sessions whose running turn was stopped, until the view that sent it has read so: a
 * stopped turn ends as any other, with what was said so far. */
const stopped = new WeakMap<Workspace, Set<string>>();
const stopKey = (scope: CommandScope, id: string) => JSON.stringify([whose(scope), id]);
/** Whether session `id`'s turn was stopped, forgetting it. */
export const takeStopped = (scope: CommandScope, id: string): boolean =>
  stopped.get(scope.workspace)?.delete(stopKey(scope, id)) ?? false;
/** Session `id`'s turn is being stopped. */
export function markStopped(scope: CommandScope, id: string): void {
  const marks = stopped.get(scope.workspace) ?? new Set();
  stopped.set(scope.workspace, marks);
  marks.add(stopKey(scope, id));
}
