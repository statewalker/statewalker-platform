// Which perspective each member works in: one of this workspace, so kept in it, by member.

import { type Ctx, OF_MEMBERS, Settings } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import { levelOf } from "./state.js";

/** By member: no setting anyone is shown. */
export const PERSPECTIVES_SETTING = `${ID}/${OF_MEMBERS}perspectives`;

const all = async (ctx: Ctx) =>
  ((await ctx.get(Settings).get(PERSPECTIVES_SETTING)) ?? {}) as Record<string, string>;

/** What `user` chose, if they did. */
export async function perspectiveOf(ctx: Ctx, user: string | undefined): Promise<string | null> {
  const chosen = user ? await all(ctx) : {};
  return user && Object.hasOwn(chosen, user) ? (chosen[user] ?? null) : null;
}

/** One change at a time, so that two members choosing at once keep both. */
let last: Promise<unknown> = Promise.resolve();

/** Keeps what `user` chose; without one (the runtime's own work) there is nobody to keep it for. */
export async function choosePerspective(
  ctx: Ctx,
  user: string | undefined,
  perspective: string,
): Promise<void> {
  if (!user) return;
  const change = last.then(async () => {
    const before = await all(ctx);
    if (Object.hasOwn(before, user) && before[user] === perspective) return;
    // those who are no members any more are forgotten
    const kept = Object.entries(before).filter(
      ([who]) => who !== user && levelOf(ctx.runtime, who),
    );
    await ctx
      .get(Settings)
      .set(PERSPECTIVES_SETTING, Object.fromEntries([...kept, [user, perspective]]), "workspace");
  });
  last = change.catch(() => {});
  await change;
}
