// The perspectives of each member: which one they work in, where they want views to stand in those of
// an application, and those they saved. Of one workspace, so kept in it, by member.

import {
  type ApplicationPlace,
  type Ctx,
  OF_MEMBERS,
  type PlaceView,
  placeCommands,
  placesIn,
  type Registry,
  type SavedPerspective,
  Settings,
  viewCommands,
  type Workspace,
} from "@statewalker/core.sdk";
import { ID } from "./api.js";
import { levelOf } from "./state.js";

/** By member: no setting anyone is shown. */
export const PERSPECTIVES_SETTING = `${ID}/${OF_MEMBERS}perspectives`;
export const OWN_PERSPECTIVES_SETTING = `${ID}/${OF_MEMBERS}own-perspectives`;

/** One that a member saved, as it is kept. */
export interface Saved {
  id: string;
  title: string;
  icon: string;
  places: ApplicationPlace[];
  /** What no place takes by its tags: the member took it out. */
  without: string[];
  shared: boolean;
}
/** Where views stand in a perspective: by the command that opens one, the ids of its places. */
export type Placed = Record<string, string[]>;
export interface Own {
  placed: Record<string, Placed>;
  saved: Saved[];
}

/** How many a member keeps, and how long all that is theirs may be as JSON: the members' are in one
 * value. */
export const MOST = 20;
export const LONGEST = 64_000;

const NONE: Own = { placed: {}, saved: [] };

async function read<T>(ctx: Ctx, key: string): Promise<Record<string, T>> {
  return ((await ctx.get(Settings).get(key)) ?? {}) as Record<string, T>;
}
const of = <T>(all: Record<string, T>, user: string): T | undefined =>
  Object.hasOwn(all, user) ? all[user] : undefined;

/** One change at a time, so that two members at once keep both. */
let last: Promise<unknown> = Promise.resolve();

/** Keeps what `next` makes of a member's part. */
async function keep<T>(
  ctx: Ctx,
  key: string,
  user: string,
  next: (before: T | undefined) => T,
): Promise<void> {
  const change = last.then(async () => {
    const all = await read<T>(ctx, key);
    const before = of(all, user);
    const now = next(before);
    if (JSON.stringify(now) === JSON.stringify(before)) return;
    // those who are no members any more are forgotten
    const kept = Object.entries(all).filter(([who]) => who !== user && levelOf(ctx.runtime, who));
    await ctx.get(Settings).set(key, Object.fromEntries([...kept, [user, now]]), "workspace");
  });
  last = change.catch(() => {});
  await change;
}

/** What `user` chose, if they did. */
export async function perspectiveOf(ctx: Ctx, user: string | undefined): Promise<string | null> {
  return (user && of(await read<string>(ctx, PERSPECTIVES_SETTING), user)) || null;
}

/** Who works in the perspective `id`, but `user`. */
export const othersIn = async (ctx: Ctx, id: string, user: string): Promise<string[]> =>
  Object.entries(await read<string>(ctx, PERSPECTIVES_SETTING))
    .filter(([who, chosen]) => who !== user && chosen === id && levelOf(ctx.runtime, who))
    .map(([who]) => who);

/** Keeps what `user` chose; without one (the runtime's own work) there is nobody to keep it for. */
export async function choosePerspective(
  ctx: Ctx,
  user: string | undefined,
  perspective: string,
): Promise<void> {
  if (user) await keep<string>(ctx, PERSPECTIVES_SETTING, user, () => perspective);
}

/** What `user` keeps of their own. */
export const ownOf = async (ctx: Ctx, user: string): Promise<Own> =>
  of(await read<Own>(ctx, OWN_PERSPECTIVES_SETTING), user) ?? NONE;

/** Changes what `user` keeps of their own. */
export const changeOwn = (ctx: Ctx, user: string, next: (own: Own) => Own): Promise<void> =>
  keep<Own>(ctx, OWN_PERSPECTIVES_SETTING, user, (before) => next(before ?? NONE));

/** Who saved a perspective, and it, of those there are. */
export async function savedBy(
  ctx: Ctx,
  id: string,
): Promise<{ user: string; saved: Saved } | null> {
  const all = await read<Own>(ctx, OWN_PERSPECTIVES_SETTING);
  for (const [user, { saved }] of Object.entries(all)) {
    const found = saved.find((one) => one.id === id);
    if (found) return { user, saved: found };
  }
  return null;
}

/** `place` with the views of `known` alone. */
const only = (place: ApplicationPlace, known: ReadonlySet<string>): ApplicationPlace => ({
  ...place,
  views: place.views.flatMap((view): PlaceView[] => {
    if (typeof view === "string") return known.has(view) ? [view] : [];
    if (!("tabs" in view)) return known.has(view.command) ? [view] : [];
    return [{ ...view, tabs: view.tabs.filter((command) => known.has(command)) }];
  }),
});

/** The places somebody made with the views that run, and those their tags take: what opens no view is
 * in none, by its name or by a tag. */
export function viewsIn(
  places: readonly ApplicationPlace[],
  registry: Registry,
  without: readonly string[] = [],
): ApplicationPlace[] {
  const known = new Set(viewCommands(registry));
  const named = places.map((place) => only(place, known));
  return placesIn(named, registry, without)
    .map((place) => only(place, known))
    .map((place) => ({ ...place, views: place.views.filter((v) => placeCommands(v).length) }));
}

/** `shown` with the places of `all` that have no view now: one may be put there. */
const withEmpty = (all: readonly ApplicationPlace[], shown: readonly ApplicationPlace[]) =>
  all.map((place) => shown.find((one) => one.id === place.id) ?? { ...place, views: [] });

/** What a member's pages are told: the perspectives they may choose beside those of the applications,
 * with the views that run, where they want views to stand in any, and every view that may stand in
 * a place. */
export async function perspectivesFor(
  ctx: Ctx,
  workspace: Workspace,
  user: string,
): Promise<{
  perspectives: SavedPerspective[];
  placed: Record<string, Placed>;
  placeable: string[];
}> {
  const { registry } = workspace;
  const known = new Set(viewCommands(registry));
  const all = Object.entries(await read<Own>(ctx, OWN_PERSPECTIVES_SETTING));
  // their own first
  all.sort(([a], [b]) => Number(b === user) - Number(a === user));
  const perspectives = all.flatMap(([who, { saved }]) =>
    saved
      .filter((one) => who === user || (one.shared && levelOf(ctx.runtime, who)))
      .map(({ id, title, icon, places, without, shared }) => ({
        id,
        title,
        icon,
        // what somebody else saved opens views and runs nothing else
        places: withEmpty(places, viewsIn(places, registry, without)),
        without,
        mine: who === user,
        shared,
      }))
      .filter((one) => one.places.some(({ views }) => views.length)),
  );
  const { placed } = all.find(([who]) => who === user)?.[1] ?? NONE;
  return {
    perspectives,
    placeable: [...known],
    placed: Object.fromEntries(
      Object.entries(placed).map(([id, views]) => [
        id,
        Object.fromEntries(Object.entries(views).filter(([command]) => known.has(command))),
      ]),
    ),
  };
}
