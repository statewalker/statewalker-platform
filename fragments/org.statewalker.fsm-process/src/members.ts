// Who the fragment acts as, and what they may do on a process or a run (statewalker/statewalker-root
// #787, ADR fsm-process-engine-as-fragment points 4 and 5), from the app runtime's access list as
// it stands:
//
//   a caller        a command or a view's action: the caller's principal (`runtime.principal()`:
//                   their own grant or their team's, an agent's narrowed token) and their rules
//                   (`Access.of`);
//   a view's member a view loading (opened, or reloaded after anyone's act): the member it is for
//                   (`params.user`) as the runtime knows them now (`runtime.member`,
//                   `Access.ofMember`), never the level they had when it was opened (#336).
//
// The runtime's path rules narrow by the processes and runs they name: a process is
// `fsm-process://<process>`, a run `fsm-process://<process>/<run>` (api.ts `processUri`, `runUri`),
// so a rule on a process covers its runs. Where a rule hides one, it is missing for that member;
// where it gives less than their level, the server half is asked with that lower level, and the
// engine's policy (point 5) decides as for a member of that level.

import {
  Access,
  type CommandScope,
  type Principal,
  type ResourceAccess,
  type Workspace,
} from "@statewalker/core.kernel";
import type { View } from "@statewalker/core.kernel/views";
import { processUri, runUri } from "./api.js";
import { serverOf } from "./link.js";
import type { Link } from "./server.js";

/** A principal and what the runtime's rules let them do at a URI. */
export interface Member {
  who: Principal;
  at(uri: string): ResourceAccess;
}

/** The caller of a command or of a view's action. */
export function callerOf(scope: CommandScope): Member {
  const who = scope.runtime.principal();
  const access = scope.workspace.registry.has(Access.id)
    ? scope.workspace.require(Access).of({ caller: scope.caller })
    : undefined;
  return { who, at: access ?? (() => who.level) };
}

/** The member a view is for, as the runtime knows them now. Throws (a 403) for one who is no
 * longer a member. */
export function memberOf(view: View, scope: CommandScope): Member {
  const user = String(view.params.user);
  const who = scope.runtime.member(user);
  const ofMember = scope.workspace.registry.has(Access.id)
    ? scope.workspace.require(Access).ofMember
    : undefined;
  return { who, at: ofMember?.(user) ?? (() => who.level) };
}

/** The member as the server half is asked at `uri`: their level there, or undefined where a rule
 * hides it. */
export function at(member: Member, uri: string): Principal | undefined {
  const access = member.at(uri);
  if (access === "hidden") return undefined;
  return { ...member.who, level: access };
}

/** The member at a process: refused as missing where it is hidden. */
export function onProcess(member: Member, process: string): Principal {
  const who = at(member, processUri(process));
  if (!who) throw new RangeError(`No process ${process}`);
  return who;
}

/** The member as they start `process`: refused where a rule leaves them less than `write` on it
 * (a reader's start the engine refuses itself). */
export function toStart(member: Member, process: string): Principal {
  const who = onProcess(member, process);
  if (member.who.level !== "read" && who.level === "read")
    throw new Error(`${who.user} may not start ${process}: a rule leaves it read-only`);
  return who;
}

/** The process each run is of, per workspace (a run never changes its process). */
const processes = new WeakMap<Workspace, Map<string, Promise<string | undefined>>>();

/** The process `run` is of, once asked of the server half. */
export function processOfRun(f: Link, workspace: Workspace, run: string) {
  let known = processes.get(workspace);
  if (!known) {
    known = new Map();
    processes.set(workspace, known);
  }
  const cache = known;
  let process = cache.get(run);
  if (!process) {
    process = serverOf(f, workspace).then((server) => server.processOf(run));
    // a run not there yet (or a failure) is asked again next time
    process.then(
      (p) => p === undefined && cache.delete(run),
      () => cache.delete(run),
    );
    cache.set(run, process);
  }
  return process;
}

/** The member at a run: refused as missing where it, or its process, is hidden (and where it
 * does not exist: the engine says so). */
export async function onRun(
  f: Link,
  workspace: Workspace,
  member: Member,
  run: string,
): Promise<Principal> {
  const process = await processOfRun(f, workspace, run);
  if (process === undefined) return member.who;
  const who = at(member, runUri(process, run));
  if (!who) throw new RangeError(`No run ${run}`);
  return who;
}

/** What a member sees of a list of runs: those no rule hides from them. */
export const visibleRuns = <R extends { run: string; process: string }>(
  member: Member,
  runs: R[],
) => runs.filter((r) => member.at(runUri(r.process, r.run)) !== "hidden");
