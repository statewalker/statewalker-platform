// What a page groups its views by (`Application.places`): the places of the workspace's application
// and of those installed into it, with the views this runtime can show.

import {
  type AnyFragment,
  type Application,
  type ApplicationPlace,
  type Perspective,
  type PlaceView,
  placeCommands,
  type Registry,
  STANDARD_PLACES,
  takesTag,
  VIEW_TAGS,
} from "@statewalker/core.sdk";

const STANDARD = Object.values(STANDARD_PLACES);

const isGroup = (view: PlaceView) => typeof view === "object" && "tabs" in view;

/** `places` with the views of the fragments that run, and those their tags take; one left with none
 * goes. */
export function placesIn(
  places: readonly ApplicationPlace[],
  registry: Registry,
): ApplicationPlace[] {
  const inMenu = registry
    .menus("view")
    .filter(({ args, when }) => !args && !when?.length)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const taken = (takes: readonly string[] | undefined) => [
    ...new Set(
      inMenu
        .map(({ command }) => command)
        .filter((command) => takesTag(takes, registry.command(command)?.tags)),
    ),
  ];
  const shown = places.map((place) => ({
    place,
    views: place.views.flatMap((view): PlaceView[] => {
      const own = placeCommands(view).filter((command) => registry.command(command));
      if (typeof view === "string" || !("tabs" in view)) return own.length ? [view] : [];
      const { takes, ...group } = view;
      const tabs = [...own, ...taken(takes).filter((command) => !own.includes(command))];
      return tabs.length ? [{ ...group, tabs }] : [];
    }),
  }));
  const named = new Set(shown.flatMap(({ views }) => views.flatMap(placeCommands)));
  return shown.flatMap(({ place: { takes, ...place }, views }) => {
    const others = taken(takes).filter((command) => !named.has(command));
    // the groups at the end stay there
    const last = views.findLastIndex((view) => !isGroup(view)) + 1;
    const groups = takes ? views.splice(last) : [];
    const all = [...views, ...others, ...groups];
    return all.length ? [{ ...place, views: all }] : [];
  });
}

/** Whether a view of every kind has its place in `places`. */
const takesAll = (places: readonly ApplicationPlace[]) =>
  VIEW_TAGS.every((tag) => places.some((place) => takesTag(place.takes, [tag])));

/** The perspectives of a workspace: that of its own application, if it has places; those of the
 * `fragments` that are applications with places; and, when none of them has a place for every view,
 * one that has. An application without places groups nothing until another one does. */
export function perspectivesOf(
  own: Application,
  fragments: readonly AnyFragment[],
  registry: Registry,
): Perspective[] {
  const installed = fragments.flatMap(({ id, title, application }) =>
    application?.places?.length
      ? [
          {
            id,
            title: application.title ?? title ?? id,
            icon: application.icon ?? "layout-grid",
            places: application.places,
          },
        ]
      : [],
  );
  const places = own.places ?? (installed.length ? STANDARD : []);
  const all: Perspective[] = [
    {
      id: own.id,
      title: own.branding?.title ?? own.title ?? own.id,
      icon: own.icon ?? "layout-grid",
      places,
    },
    ...installed,
  ];
  if (installed.length && !all.some((p) => takesAll(p.places)))
    all.push({
      id: "everything",
      title: { en: "Everything", fr: "Tout", de: "Alles", ru: "Всё", ar: "الكل" },
      icon: "blocks",
      places: STANDARD,
    });
  return all.flatMap((p) => {
    const shown = placesIn(p.places, registry);
    return shown.length ? [{ ...p, places: shown }] : [];
  });
}
