// What a page groups its views by (`Application.places`): the places of the workspace's application
// and of those installed into it, with the views this runtime can show.

import {
  type AnyFragment,
  type Application,
  type ApplicationPlace,
  type Perspective,
  placesIn,
  type Registry,
  STANDARD_PLACES,
  takesTag,
  VIEW_TAGS,
} from "@statewalker/core.sdk";

const STANDARD = Object.values(STANDARD_PLACES);

/** Whether a view of every kind has its place in `places`. */
const takesAll = (places: readonly ApplicationPlace[]) =>
  VIEW_TAGS.every((tag) => places.some((place) => takesTag(place.takes, [tag])));

/** The perspectives of a workspace: that of its own application, if it has places; those of the
 * `fragments` that are applications with places; and, when none of them has a place for every view,
 * one that has. The first is there also for an application without places, with the standard ones: what
 * is shown beside a perspective that a person made. */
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
  const places = own.places ?? STANDARD;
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
