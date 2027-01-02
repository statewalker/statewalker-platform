// What others shared with a person names their first key, whichever device they use today
// (../profile-cell.ts `person`), and goes on naming it after that key is lost. So a key is the person
// of one name only, for good: with a second one, whoever has a lost key would be its person again.
// The profile object named after the key keeps that name. A visitor who signs in as somebody (people.ts
// `join`) is no second name: theirs ends, and what it was given is that person's.

import { principalOf } from "@statewalker/core.sdk/access/sign-in";
import type { Env } from "../index.js";

const keyOf = (env: Env, person: string) => env.PROFILE.getByName(principalOf(person));

/** The name whose person the key `person` is, or was; undefined for none. */
export const nameOfKey = (env: Env, person: string): Promise<string | undefined> =>
  keyOf(env, person).call("keyOf", []);

/** Whether the key `person` is the person of `name`: it is from now on, unless another name has it. */
export const isKeyOf = async (env: Env, person: string, name: string): Promise<boolean> =>
  (await keyOf(env, person).call("keepKeyOf", [name])) === name;
