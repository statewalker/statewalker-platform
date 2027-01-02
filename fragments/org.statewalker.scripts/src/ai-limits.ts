// What a project's scripts used of the owner's model (statewalker/statewalker-root#1201), and
// whether they may ask it again: under the grant's tokens of a month, all together, and under those
// of a day for each who opens their page. Kept in the project's instance of the server part. A
// request is counted once it is answered. A run, and each who opens a page, makes one at a time, and
// the project a few (server.ts): what goes over a limit is at most those that go on then.

import type { ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { AiGrant } from "./grant.js";
import type { ScriptRequest } from "./harness.js";

export const aiState = {
  /** The tokens used in a month (UTC, "2027-03"). */
  aiUsed: s.json<{ month: string; tokens: number }>(
    { type: "object" },
    { default: { month: "", tokens: 0 } },
  ),
  /** Those used for each who opened the page today: `<day>/<who>`. */
  aiVisits: s.map(s.number()),
};
type Ctx = Pick<ServerContext<typeof aiState>, "state">;

/** Whose request of the page a run answers. */
export interface Asker {
  /** A name of theirs that says nothing of them. */
  who: string;
  /** They have no account here. */
  visitor: boolean;
}

const dayNow = () => new Date().toISOString().slice(0, 10);
const monthNow = () => dayNow().slice(0, 7);

/** What was used this month. */
export function aiUsed({ state }: Ctx): { month: string; tokens: number } {
  const month = monthNow();
  const used = state.get("aiUsed");
  return used.month === month ? used : { month, tokens: 0 };
}

/** Why the scripts may not ask the model now, for `asker` where a page is answered. */
export function aiRefusal(
  ctx: Ctx,
  grant: AiGrant | undefined,
  asker: Asker | undefined,
): string | undefined {
  if (!grant)
    return "The scripts of this project may not ask the model: an administrator allows it, in the view of the variables and the grant";
  if (asker?.visitor && grant.visitor === undefined)
    return "The scripts of this project may not ask the model for visitors: an administrator allows it, with a limit for each of them";
  const { month, tokens } = aiUsed(ctx);
  if (tokens >= grant.tokens)
    return `The scripts of this project used what they may of the model: ${tokens} of ${grant.tokens} tokens in ${month}`;
  if (!asker || grant.visitor === undefined) return undefined;
  const today = ctx.state.map("aiVisits").get(`${dayNow()}/${asker.who}`) ?? 0;
  return today < grant.visitor
    ? undefined
    : `This visitor used what one may of the model in a day: ${today} of ${grant.visitor} tokens`;
}

/** The tokens that are left for `asker`. */
export function aiLeft(ctx: Ctx, grant: AiGrant | undefined, asker: Asker | undefined): number {
  const left = (grant?.tokens ?? 0) - aiUsed(ctx).tokens;
  if (!asker || grant?.visitor === undefined) return left;
  const today = ctx.state.map("aiVisits").get(`${dayNow()}/${asker.who}`) ?? 0;
  return Math.min(left, grant.visitor - today);
}

/** Whether it is `asker` alone who may not ask now: another one still may. */
export const aiRefusesOnly = (ctx: Ctx, grant: AiGrant | undefined, asker: Asker | undefined) =>
  !!aiRefusal(ctx, grant, asker) && !aiRefusal(ctx, grant, undefined);

/** Counts what a request used. */
export function countAi(ctx: Ctx, asker: Asker | undefined, tokens: number): void {
  if (!tokens) return;
  const { month, tokens: before } = aiUsed(ctx);
  ctx.state.put("aiUsed", { month, tokens: before + tokens });
  if (!asker) return;
  const visits = ctx.state.map("aiVisits");
  const today = `${dayNow()}/`;
  // nobody's visit is kept for longer than its day
  for (const [at] of visits.list()) if (!at.startsWith(today)) visits.delete(at);
  const at = `${today}${asker.who}`;
  visits.put(at, (visits.get(at) ?? 0) + tokens);
}

/** The network address a visitor comes from, as the host or the nearest server in front says: what the
 * visitor wrote themselves stands before it. Of IPv6 the part that one household or office has. ""
 * where nothing says: those visitors count as one. */
export function addressOf(headers: ScriptRequest["headers"]): string {
  const of = (name: string) =>
    headers
      .filter(([its]) => its.toLowerCase() === name)
      .map(([, value]) => value)
      .join(",");
  const address = (
    of("x-forwarded-for").split(",").at(-1)?.trim() || of("cf-connecting-ip")
  ).toLowerCase();
  if (!address.includes(":") || address.includes(".")) return address;
  const [head = "", tail] = address.replace(/^\[|\].*$/g, "").split("::");
  const groups = head ? head.split(":") : [];
  while (tail !== undefined && groups.length < 4) groups.push("0");
  return groups.slice(0, 4).join(":");
}

/** Who asks a page: a member by their name, a visitor by where they come from; neither is kept, only
 * what `salt` and they give. */
export async function askerOf(
  salt: string,
  headers: ScriptRequest["headers"],
  member: string | undefined,
): Promise<Asker> {
  const visitor = member === undefined;
  const text = `${salt}/${dayNow()}/${visitor ? `visitor ${addressOf(headers)}` : `member ${member}`}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const who = [...new Uint8Array(digest).slice(0, 12)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return { who, visitor };
}
