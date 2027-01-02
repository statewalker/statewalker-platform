// The views of an application's places (`ApplicationPlace`): those that are named and run, and those
// that tags take.

import { type ApplicationPlace, type PlaceView, placeCommands } from "./catalog.js";
import type { Registry } from "./registry.js";
import { takesTag } from "./tokens.js";

const isGroup = (view: PlaceView) => typeof view === "object" && "tabs" in view;

/** The commands that open a view from the View menu, in its order: what a person or an agent may put in
 * a place. One that does something else is none of them, as entering a place runs its first. */
export function viewCommands(registry: Registry): string[] {
  const opens = (id: string) => {
    const { output } = (registry.command(id) ?? {}) as { output?: { properties?: object } };
    return !!output?.properties && "surfaceId" in output.properties;
  };
  return [...new Set(inViewMenu(registry).filter(opens))];
}

/** The commands of the View menu that need nothing chosen first. */
const inViewMenu = (registry: Registry): string[] =>
  registry
    .menus("view")
    .filter(({ args, when }) => !args && !when?.length)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(({ command }) => command);

/** `places` with the views of the fragments that run, and those their tags take; one left with none
 * goes. Asked again with what it gave, it adds only what came since. `without`: the commands that no
 * tag takes, as somebody took them out. */
export function placesIn(
  places: readonly ApplicationPlace[],
  registry: Registry,
  without: readonly string[] = [],
): ApplicationPlace[] {
  const inMenu = inViewMenu(registry).filter((command) => !without.includes(command));
  const taken = (takes: readonly string[] | undefined) => [
    ...new Set(inMenu.filter((command) => takesTag(takes, registry.command(command)?.tags))),
  ];
  const shown = places.map((place) => ({
    place,
    views: place.views.flatMap((view): PlaceView[] => {
      const own = placeCommands(view).filter((command) => registry.command(command));
      if (typeof view === "string" || !("tabs" in view)) return own.length ? [view] : [];
      const { takes, ...group } = view;
      const tabs = [...own, ...taken(takes).filter((command) => !own.includes(command))];
      return tabs.length ? [{ ...group, tabs, ...(takes ? { takes } : {}) }] : [];
    }),
  }));
  const named = new Set(shown.flatMap(({ views }) => views.flatMap(placeCommands)));
  return shown.flatMap(({ place: { takes, ...place }, views }) => {
    const others = taken(takes).filter((command) => !named.has(command));
    // the groups at the end stay there
    const last = views.reduce((after, view, i) => (isGroup(view) ? after : i + 1), 0);
    const groups = takes ? views.splice(last) : [];
    const all = [...views, ...others, ...groups];
    return all.length ? [{ ...place, views: all, ...(takes ? { takes } : {}) }] : [];
  });
}

/** `places` with views where a person put them (`at`: by command, the ids of its places): out of the
 * others, and after the views there. An id that is no place here counts for nothing, and a view none of
 * whose places is here stays where it was. */
export function placeViews(
  places: readonly ApplicationPlace[],
  at: Readonly<Record<string, readonly string[]>> = {},
): ApplicationPlace[] {
  const ids = new Set(places.map((p) => p.id));
  const moved = new Map(
    Object.entries(at).filter(([, to]) => !to.length || to.some((id) => ids.has(id))),
  );
  if (!moved.size) return [...places];
  return places.map((place) => {
    const stays = (command: string) => moved.get(command)?.includes(place.id) ?? true;
    const views = place.views.flatMap((view): PlaceView[] => {
      if (typeof view === "string" || !("tabs" in view))
        return placeCommands(view).every(stays) ? [view] : [];
      const tabs = view.tabs.filter(stays);
      return tabs.length ? [{ ...view, tabs }] : [];
    });
    const there = new Set(views.flatMap(placeCommands));
    const come = [...moved].flatMap(([command, to]) =>
      to.includes(place.id) && !there.has(command) ? [command] : [],
    );
    return { ...place, views: [...views, ...come] };
  });
}
