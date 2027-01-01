// How the page looks to one person: the theme, a style and an accent of their own. The owner's are in
// their profile, with their other settings, on every runtime of theirs. Nobody else may write there,
// and what the owner chose is not theirs: every other member's are kept in this workspace, by member.

import { type Ctx, Members, OF_MEMBERS, Settings } from "@statewalker/core.sdk";
import { ACCENT_SETTING, ID, STYLE_SETTING, THEME_SETTING } from "./api.js";
import { levelOf } from "./state.js";

/** Each by its setting. */
const PARTS = {
  [THEME_SETTING]: "theme",
  [STYLE_SETTING]: "style",
  [ACCENT_SETTING]: "accent",
} as const;
export type LookPart = (typeof PARTS)[keyof typeof PARTS];
export type Look = Record<LookPart, unknown>;

/** Which part of the look the setting `key` is, if it is one. */
export const lookPart = (key: string): LookPart | undefined =>
  Object.hasOwn(PARTS, key) ? PARTS[key as keyof typeof PARTS] : undefined;

/** What the members but the owner chose, by member: no setting anyone is shown. */
export const LOOKS_SETTING = `${ID}/${OF_MEMBERS}looks`;
type Looks = Record<string, Partial<Record<LookPart, string>>>;
/** The longest value kept. */
const MAX = 64;

const looksOf = async (ctx: Ctx) => ((await ctx.get(Settings).get(LOOKS_SETTING)) ?? {}) as Looks;

/** Whether `user`'s own settings are the profile's (without one: the runtime's own work). */
const isOwner = (ctx: Ctx, user: string | undefined) => {
  if (!user || !ctx.workspace.registry.has(Members.id)) return true;
  return ctx
    .get(Members)
    .list()
    .some((m) => m.owner && m.name === user);
};

/** What everyone sees who chose nothing: the workspace's, else the application's. */
export async function sharedLook(ctx: Ctx): Promise<Look> {
  const look = {} as Look;
  for (const [key, part] of Object.entries(PARTS)) {
    const at = await ctx.get(Settings).inspect(key);
    look[part] = at.workspace ?? at.application ?? at.feature ?? at.default;
  }
  return look;
}

/** What `user` chose themselves. */
export async function ownLook(ctx: Ctx, user: string | undefined): Promise<Partial<Look>> {
  if (!isOwner(ctx, user)) {
    const looks = await looksOf(ctx);
    return Object.hasOwn(looks, user as string) ? { ...looks[user as string] } : {};
  }
  const look: Partial<Look> = {};
  for (const [key, part] of Object.entries(PARTS)) {
    const value = (await ctx.get(Settings).inspect(key)).user;
    if (value !== undefined && value !== null) look[part] = value;
  }
  return look;
}

/** One change at a time, so that two members choosing at once keep both. */
let last: Promise<unknown> = Promise.resolve();

/** Keeps what the caller `user` chose; null: they go back to the workspace's. */
export async function chooseLook(
  ctx: Ctx,
  user: string | undefined,
  key: string,
  value: unknown,
): Promise<void> {
  const part = lookPart(key);
  const settings = ctx.get(Settings);
  if (!part || isOwner(ctx, user)) {
    // the owner's profile: authorized against the caller's token
    await settings.set(key, value, "user", { caller: ctx.caller });
    return;
  }
  if (value !== null && (typeof value !== "string" || value.length > MAX))
    throw new Error(`No such ${part}`);
  const change = last.then(async () => {
    const looks = await looksOf(ctx);
    const { [part]: _, ...others } = Object.hasOwn(looks, user as string)
      ? (looks[user as string] ?? {})
      : {};
    const mine = value === null ? others : { ...others, [part]: value };
    // those who are no members any more are forgotten
    const kept = Object.entries(looks).filter(([who]) => who !== user && levelOf(ctx.runtime, who));
    if (Object.keys(mine).length) kept.push([user as string, mine]);
    await settings.set(LOOKS_SETTING, kept.length ? Object.fromEntries(kept) : null, "workspace");
  });
  last = change.catch(() => {});
  await change;
}
