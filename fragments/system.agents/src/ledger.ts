// What the owner's model has read and written (statewalker/statewalker-root#1187), kept in the
// fragment's server part: one line per UTC day, member, fragment that asked and model. A one-shot
// request is added when it is answered (`add`). A chat's turn makes many requests, whose total so
// far the harness gives each time it is read: what is new since the last read is added
// (`follow`), so reading a turn twice counts it once. Tokens, not money: prices are the
// provider's, and change.

import type { ServerContext } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { ModelUse, UsageLine } from "./api.js";

const use = {
  input: s.number(),
  output: s.number(),
  cached: s.number(),
  requests: s.number(),
};

/** Whose request, which fragment asked, and of which model. */
export interface Asked {
  user: string;
  for: string;
  model: string;
}

/** A turn's: also the conversation whose harness workspace it runs in, when it has its own. */
export interface AskedInTurn extends Asked {
  own?: string;
}

export const ledgerState = {
  /** `<day>/<user>/<fragment>/<model>`, each URI-encoded. */
  spent: s.map(s.object(use)),
  /** The turns followed now, by id: whose they are, and what is counted of them. */
  counting: s.map(
    s.object({
      user: s.string(),
      for: s.string(),
      model: s.string(),
      own: s.optional(s.string()),
      ...use,
    }),
  ),
};
type Ctx = Pick<ServerContext<typeof ledgerState>, "state" | "emit" | "used">;

const NONE: ModelUse = { input: 0, output: 0, cached: 0, requests: 0 };
const KEYS = Object.keys(NONE) as (keyof ModelUse)[];
const combine = (a: ModelUse, b: ModelUse, by: (a: number, b: number) => number): ModelUse =>
  Object.fromEntries(KEYS.map((k) => [k, by(a[k], b[k])])) as unknown as ModelUse;

/** The tokens of a use, read and written. */
export const tokensOf = (u: ModelUse) => u.input + u.output;

/** The month of now, in UTC ("2027-03"). */
export const monthNow = () => new Date().toISOString().slice(0, 7);

/** Adds `more` to today's line; whether there was anything to add. */
export function add(
  { state, used }: Pick<Ctx, "state" | "used">,
  asked: Asked,
  more: ModelUse,
): boolean {
  if (!KEYS.some((k) => more[k] > 0)) return false;
  used?.({ modelTokens: tokensOf(more) });
  const day = new Date().toISOString().slice(0, 10);
  const line = [day, asked.user, asked.for, asked.model].map(encodeURIComponent).join("/");
  const spent = state.map("spent");
  spent.put(
    line,
    combine(spent.get(line) ?? NONE, more, (a, b) => a + b),
  );
  return true;
}

/** Begins to count a turn: nothing of it is counted yet. */
export function begin({ state }: Ctx, turn: string, asked: AskedInTurn): void {
  const counting = state.map("counting");
  if (!counting.get(turn)) counting.put(turn, { ...asked, ...NONE });
}

/** Counts what turn `turn` used since it was last read; `total` is all it used so far. A turn not
 * begun, or ended, is not counted. */
export function follow(ctx: Ctx, turn: string, total: ModelUse, ended: boolean): boolean {
  const counting = ctx.state.map("counting");
  const kept = counting.get(turn);
  if (!kept) return false;
  const { user, for: by, model, own, ...before } = kept;
  const asked = { user, for: by, model };
  const added = add(
    ctx,
    asked,
    combine(total, before, (a, b) => Math.max(0, a - b)),
  );
  if (ended) counting.delete(turn);
  else if (added)
    counting.put(turn, { ...asked, ...(own ? { own } : {}), ...combine(total, before, Math.max) });
  return added;
}

/** The turns of `user` still counted, in the harness workspace of `own`: also those nobody follows
 * any more. */
export const begun = ({ state }: Ctx, user: string, own?: string): string[] =>
  state
    .map("counting")
    .list()
    .flatMap(([turn, t]) => (t.user === user && t.own === own ? [turn] : []));

/** The lines of `month`, oldest first. */
export const linesOf = ({ state }: Pick<Ctx, "state">, month: string): UsageLine[] =>
  state
    .map("spent")
    .list(`${month}-`)
    .map(([line, spent]) => {
      const [day = "", user = "", by = "", model = ""] = line.split("/").map(decodeURIComponent);
      return { day, user, for: by, model, ...spent };
    });

/** Why the owner's model may not be asked now, when this month's tokens reached `limit`. */
export function refusal(ctx: Pick<Ctx, "state">, limit: number | undefined): string | undefined {
  if (!limit) return undefined;
  const month = monthNow();
  const used = linesOf(ctx, month).reduce((sum, l) => sum + tokensOf(l), 0);
  return used < limit
    ? undefined
    : `The monthly limit of the owner's model is reached: ${used} of ${limit} tokens in ${month}. It starts again next month, or when the owner raises it in the settings`;
}
