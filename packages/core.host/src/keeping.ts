// What a keeper does about everybody's applications and accounts (statewalker/statewalker-root#1364):
// deletes them, and cleans up after visitors who never came back, by hand or every night
// (profile-cell.ts `alarm`). Each object deletes its own; the list of the host (people.ts,
// applications.ts) goes last, so that whatever was cut off is found again.

import { principalOf } from "@statewalker/core.sdk/access/sign-in";
import type { Env } from "./env.js";
import { PEOPLE } from "./people.js";

/** Somebody whom a clean-up removes, with all they have. */
export interface Idle {
  name: string;
  /** When they, or anybody in their applications, were here last (ms since the epoch). */
  used: number;
  applications: number;
  bytes: number;
}

const DAY = 24 * 60 * 60 * 1000;
/** How many accounts one clean-up removes: the rest the next time. */
const AT_ONCE = 200;

type Hosts = Pick<Env, "RUNTIME" | "PROFILE">;
const host = (env: Hosts) => env.PROFILE.getByName(PEOPLE);

/** Does `what` with the app runtime, and answers true. One that moved to a browser is nobody's here any
 * more: it leaves the host's list, and the answer is false. */
async function here(env: Hosts, runtime: string, what: () => Promise<unknown>): Promise<boolean> {
  try {
    await what();
    return true;
  } catch (e) {
    const { name, moving } = (e ?? {}) as { name?: string; moving?: boolean };
    if (name !== "ObjectMovedError" || moving) throw e; // on its way, it may still answer here
    await host(env).call("hostForgetApplication", [runtime]);
    return false;
  }
}

/** Deletes the application with this ID: its owner can restore it for a while, or nobody, `forGood`.
 * False when there is none. */
export async function deleteApplication(env: Hosts, id: string, forGood: boolean) {
  const runtime = await host(env).call("hostRuntimeOf", [id]);
  if (!runtime) return false;
  return here(env, runtime, () =>
    env.RUNTIME.getByName(runtime).call("removeRuntime", [{ forGood }]),
  );
}

/** Deletes `name` with the applications they own, for good: what opens the name, its settings, its
 * saved keys, and their access to what others own. Refused ("last") for the only keeper. */
export async function deletePerson(env: Hosts, name: string): Promise<"gone" | "unknown" | "last"> {
  const may = await host(env).call("hostMayForget", [name]);
  if (may !== "yes") return may;
  await host(env).call("hostGoing", [name]); // nothing new while this goes on
  const { names, runtimes, shared } = await host(env).call("hostOwned", [name]);
  for (const runtime of runtimes)
    await here(env, runtime, () =>
      env.RUNTIME.getByName(runtime).call("removeRuntime", [{ forGood: true }]),
    );
  // while their profile says which keys they have: whoever gets the name later has nothing of theirs
  for (const { runtime, who } of shared)
    await here(env, runtime, () => env.RUNTIME.getByName(runtime).call("share", [who, null]));
  for (const each of names) {
    const profile = env.PROFILE.getByName(each);
    // no access list names these keys any more: a browser that comes again starts anew
    for (const key of await profile.call("keysOnce", []))
      await env.PROFILE.getByName(principalOf(key)).call("forget", []);
    await profile.call("forget", []);
  }
  await host(env).call("hostForget", [name]);
  return "gone";
}

/** The visitors who were not here for `days`, nor anybody in their applications, and whom only a
 * browser's key opens: nobody knows who they are. Not those who share an application with somebody
 * known: who was invited or is trusted, or has a passkey. */
export const idleSince = (env: Hosts, days: number, now = Date.now()): Promise<Idle[]> =>
  host(env).call("hostIdle", [now - days * DAY]);

/** Removes them. Each is asked about again just before, for somebody may have come back. */
export async function cleanUp(env: Hosts, days: number, now = Date.now()): Promise<Idle[]> {
  const gone: Idle[] = [];
  for (const { name } of (await idleSince(env, days, now)).slice(0, AT_ONCE)) {
    const idle = (await idleSince(env, days, now)).find((i) => i.name === name);
    // the name's own profile knows best whether it has another way in
    const profile = env.PROFILE.getByName(name);
    if (!idle || (await profile.call("passkeys", [])).length) continue;
    try {
      if ((await deletePerson(env, name)) === "gone") gone.push(idle);
    } catch (e) {
      console.warn(`The clean-up left ${name}:`, e);
    }
  }
  return gone;
}
