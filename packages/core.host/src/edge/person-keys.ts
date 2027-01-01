// What others shared with a person names their first key, whichever device they use today
// (../profile-cell.ts `person`). That key may be lost: a recovery, or a removal, takes it off the
// person's devices, and they keep what was shared. Whoever has the lost key could then take another
// name with it, and would be that person again. So such a key is kept as retired, for the whole host,
// in the profile object named after it: no name but its person's own may stand for it any more.

import { principalOf } from "@statewalker/core.sdk/access/sign-in";
import type { Env } from "../index.js";

const keyOf = (env: Env, person: string) => env.PROFILE.getByName(principalOf(person));

/** Whether `person`, a key, was retired as the key of somebody: by another name than `name`, when it
 * is given. */
export async function isRetired(env: Env, person: string, name?: string): Promise<boolean> {
  const by = await keyOf(env, person).call("retiredBy", []);
  return by !== undefined && by !== name;
}

/** Retires the first key of `name` once none of its devices has it. Asked after each change of the
 * devices and at each sign-in, so one that was interrupted is made up for. */
export async function retireLost(env: Env, name: string): Promise<void> {
  const lost = await env.PROFILE.getByName(name).call("lostKey", []);
  if (lost !== undefined) await keyOf(env, lost).call("retire", [name]);
}
