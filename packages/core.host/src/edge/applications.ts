// A person's applications (../applications.ts):
//
//   GET /applications       -> { applications, deleted, restorableDays }   those the token's person may open,
//                              the last used first; their own that they deleted and can restore
//   GET /applications/<id>  -> the one of this ID; a 404 when it is none of theirs, or nobody's
//
//   GET /applications/use[?month=2027-01]  -> what those of the token's person used (../use.ts)
//
// A runtime that the list has not heard of yet, made before there was one, is asked to tell it first.

import { AuthError, principalsOf } from "@statewalker/core.sdk/access";
import { authorized, verifyToken } from "@statewalker/core.sdk/access/tokens";
import type { Env, ListedApplication, MonthOfUse } from "../index.js";
import { PEOPLE } from "../index.js";

export const APPLICATIONS_ROUTE = "/applications";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** What the applications that the holder of `token` owns used in `month`, this one by default. */
export async function useOf(env: Env, token: string, month?: string | null): Promise<MonthOfUse> {
  const { user, teams, agent } = verifyToken(token, env.AUTH_PUBLIC_KEY);
  if (agent !== undefined)
    throw new AuthError(403, "An agent does not see what is used here", user);
  // a token narrowed to one application is refused: no application has this address
  authorized(token, env.AUTH_PUBLIC_KEY, {
    ...{ runtime: `${user}/`, owner: user, operation: "describe", needs: "read", rights: {} },
  });
  const asked = month && MONTH.test(month) ? month : new Date().toISOString().slice(0, 7);
  return env.PROFILE.getByName(PEOPLE).call("hostUsed", [
    asked,
    [...new Set([user, ...teams])],
    user,
    env.AUTH_OPEN === "1",
  ]);
}

/** The applications that the holder of `token` may open with it: one that a runtime's code narrowed
 * to that runtime tells of no other. */
export async function applicationsOf(env: Env, token: string): Promise<ListedApplication[]> {
  const { user, teams } = verifyToken(token, env.AUTH_PUBLIC_KEY);
  const names = [...new Set([user, ...teams])];
  const who = principalsOf({ user, teams });
  const host = env.PROFILE.getByName(PEOPLE);
  const reached = await Promise.all(
    names.map((name) => env.PROFILE.getByName(name).call("runtimes", [])),
  );
  const untold = await host.call("hostUnknownApplications", [[...new Set(reached.flat())]]);
  await Promise.all(
    untold.map((runtime: string) =>
      // one that fails to start is left out, not the whole list with it
      Promise.resolve(env.RUNTIME.getByName(runtime).call("register", [])).catch(() => undefined),
    ),
  );
  const all = (await host.call("hostApplications", [names, who])) as ListedApplication[];
  return all.filter(({ runtime, owner, role }) => {
    try {
      authorized(token, env.AUTH_PUBLIC_KEY, {
        runtime,
        owner,
        operation: "describe",
        needs: "read",
        rights: { [who[0] ?? user]: role },
      });
      return true;
    } catch (e) {
      if (e instanceof AuthError) return false;
      throw e;
    }
  });
}
