// What a member's level on the app runtime grants of the engine's acts (ADR point 5), for the engine's
// policy (engine.ts) and for what the views offer (views.ts).

import type { Act } from "@statewalker/fsm.process";

export type Level = "read" | "write" | "admin";

/**
 * What a level grants (ADR point 5): read reads; write also starts, answers the requests addressed
 * to it and cancels its own runs; admin does everything. No level, nothing. `owner` is the run's
 * owner, when the act is on a run: a run's requests are addressed to its owner (#788), so only
 * they, or an admin, answer them; a request that names a person is that person's (`addressed`,
 * #952).
 */
export function grants(
  level: Level | undefined,
  act: Act,
  actor: string,
  owner?: string,
  addressed = false,
): boolean {
  if (!level) return false;
  if (level === "admin") return true;
  if (act === "run.read") return true;
  if (level === "read") return false;
  if (act === "process.start" || act.startsWith("process.start:")) return true;
  if (act === "run.answer") return addressed || owner === actor;
  if (act === "run.cancel") return owner === actor;
  return false;
}

/** Whether a request addressed to `to` (the person it names, or its run's owner) is `who`'s: only
 * they, or an admin, see and answer it (#788); an agent acts as its user, never as more. */
export const addressedTo = (who: { user: string; level: string }, to: string) =>
  who.level === "admin" || who.user === to;
