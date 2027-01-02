// A call of a fragment's instance from code the host does not trust with other runtimes: the
// Worker of a fragment's own (fragment-worker.ts), or a runtime's loaded code
// (runtime-supervisor.ts).

import { instanceOf } from "@statewalker/core.sdk";

/** The methods whose first arguments name the instance's runtime and fragment. */
const PINNED = [
  "invoke",
  "jobReport",
  "jobRead",
  "jobCancel",
  "jobStep",
  "instanceAdd",
  "instanceDelete",
];

/** The arguments of a call of `method` on the instance `name`, with the runtime and the fragment
 * the name says, never the caller's (a job's: statewalker/statewalker-root#880); an invoke's key
 * too (its sixth argument), the one the name says or none. The room its owner has left (the
 * seventh) passes: it holds for the caller's own instances alone. */
export function pinnedArgs(name: string, method: string, args: unknown[]): unknown[] {
  if (!PINNED.includes(method)) return args;
  const instance = instanceOf(name);
  if (!instance) throw new Error(`"${name}" is not an instance`);
  const { appRuntime, fragmentId, key } = instance;
  const sent: unknown[] = [appRuntime, fragmentId, ...args.slice(2)];
  if (method === "invoke") {
    const room = args[6];
    sent.length = Math.min(sent.length, 5);
    if (key !== undefined || room !== undefined)
      sent.push(...Array(5 - sent.length).fill(undefined), key);
    if (room !== undefined) sent.push(room);
  }
  return sent;
}
