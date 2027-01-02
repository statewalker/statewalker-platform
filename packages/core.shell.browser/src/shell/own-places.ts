// What a person does with the places of their perspective: puts a view in another one or takes it out,
// saves the places they see under a name, shares and deletes those they saved. The workbench keeps it,
// for them alone (`PlaceViews`, `SavePerspective`); app-places.ts shows it.

import type { ApplicationPlace } from "@statewalker/core.sdk";
import type { PointMenuEntry } from "@statewalker/core.ui.view-shadcn";
import {
  DeletePerspective,
  PlaceViews,
  SavePerspective,
  SharePerspective,
} from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import { appPlaces, inLocale, PERSPECTIVE_GROUP } from "./app-places.js";
import { memberOf } from "./member.js";
import type { Placed } from "./menus.js";
import { openPicker } from "./picker.js";
import { openedBy } from "./place-views.js";
import { type MenuItem, runCommand } from "./workbench.js";

const WORKBENCH = "workbench";

interface Texts {
  t(key: string, english: string, params?: Record<string, unknown>): string;
  locale: string;
}

/** Every view that may stand in a place, as the View menu has them. */
function viewsOf(client: ClientStub): MenuItem[] {
  const { menus } = (client.model(WORKBENCH) ?? {}) as {
    menus?: { bar?: { id: string; items: MenuItem[] }[] };
  };
  const items = menus?.bar?.find((m) => m.id === "view")?.items ?? [];
  const { placeable = [] } = (client.model(memberOf(client).view ?? "") ?? {}) as {
    placeable?: string[];
  };
  return placeable.flatMap((command) => items.find((i) => i.command === command) ?? []);
}

const run = (client: ClientStub, command: { id: string }, args: object) =>
  void runCommand(client, WORKBENCH, { command: command.id, args });

/** Puts the view of `command` in a place, or takes it out; out of all, it is shown in none. */
function toggle(client: ClientStub, command: string, place: string): void {
  const perspective = appPlaces.current()?.id;
  if (perspective === undefined) return;
  const views = appPlaces.toggled(command, place);
  if (!views[command]?.length)
    appPlaces.out((client.surfaceIds?.() ?? []).filter((id) => openedBy(client, id) === command));
  run(client, PlaceViews, { perspective, views });
}

/** The places that the view of `command` may stand in, those where it stands marked. */
export function placeEntries(
  client: ClientStub,
  command: string | undefined,
  { locale }: Texts,
): PointMenuEntry[] {
  if (!command || !viewsOf(client).some((item) => item.command === command)) return [];
  return appPlaces.placesFor(command).map(({ place, has }) => ({
    label: inLocale(place.title, locale) ?? place.id,
    ...(has ? { icon: "check" } : {}),
    onSelect: () => toggle(client, command, place.id),
  }));
}

/** A place by its name, with that of the views it holds this one among ("Files › About This File"). */
function whereIn({ title, views }: ApplicationPlace, command: string, locale: string): string {
  const among = views.find(
    (view) => typeof view === "object" && "tabs" in view && view.tabs.includes(command),
  );
  const names = [title, typeof among === "object" && "tabs" in among ? among.title : undefined];
  return names.flatMap((name) => inLocale(name, locale) ?? []).join(" › ");
}

/** Every view with the places it stands in, to choose one; then the places for it. */
export function arrangeViews(client: ClientStub, { t, locale }: Texts): void {
  openPicker({
    title: ["places.arrange", "Arrange Views"],
    placeholder: ["places.arrange.view", "Which view?"],
    items: () => {
      const byName = new Intl.Collator(locale).compare;
      const all = viewsOf(client).sort((a, b) => byName(a.title, b.title));
      return all.map(({ command, title, icon }) => {
        const places = appPlaces.placesFor(command).filter(({ has }) => has);
        return {
          id: command,
          label: title,
          icon: icon ?? "app-window",
          detail:
            places.map(({ place }) => whereIn(place, command, locale)).join(", ") ||
            t("places.nowhere", "in no place"),
          choose: () => placesOfView(client, { command, title }, { t, locale }),
        };
      });
    },
  });
}

function placesOfView(
  client: ClientStub,
  { command, title }: { command: string; title: string },
  { t, locale }: Texts,
): void {
  openPicker({
    title: ["places.of", "Places of a View"],
    placeholder: ["places.of.which", "In which place?"],
    items: () =>
      appPlaces.placesFor(command).map(({ place, has }) => {
        const name = inLocale(place.title, locale) ?? place.id;
        return {
          id: place.id,
          icon: place.icon,
          label: has
            ? t("places.remove", "Take {view} out of {place}", { view: title, place: name })
            : t("places.add", "Put {view} in {place}", { view: title, place: name }),
          choose: () => toggle(client, command, place.id),
        };
      }),
  });
}

/** What the View menu has of it. */
export function ownEntries(client: ClientStub, texts: Texts): Placed[] {
  const current = appPlaces.current();
  if (!current) return [];
  const { t, locale } = texts;
  const saved = appPlaces.saved();
  const mine = saved?.mine ? saved : undefined;
  const { level } = memberOf(client);
  const shares = mine && level !== "read";
  const entry = (order: number, icon: string, label: string, onSelect: () => void): Placed => ({
    label,
    icon,
    group: PERSPECTIVE_GROUP,
    order,
    onSelect,
  });
  const perspective = current.id;
  const title = inLocale(current.title, locale) ?? perspective;
  return [
    entry(101, "panel-left", t("places.arrange.views", "Arrange Views in Places…"), () =>
      arrangeViews(client, texts),
    ),
    entry(102, "save", t("perspectives.save", "Save as a Perspective…"), () => {
      appPlaces.save();
      const { places } = current;
      run(client, SavePerspective, { places, without: appPlaces.without(), icon: current.icon });
    }),
    ...(shares
      ? [
          entry(
            103,
            "share-2",
            mine.shared
              ? t("perspectives.unshare", "Stop Sharing “{title}”…", { title })
              : t("perspectives.share", "Share “{title}” with the Workspace", { title }),
            () => run(client, SharePerspective, { perspective, shared: !mine.shared }),
          ),
        ]
      : []),
    ...(mine
      ? [
          entry(104, "trash-2", t("perspectives.delete", "Delete “{title}”…", { title }), () =>
            run(client, DeletePerspective, { perspective }),
          ),
        ]
      : []),
  ];
}

/** Puts the views back where the application has them, if the person moved some. */
export function resetViews(client: ClientStub): void {
  const perspective = appPlaces.current()?.id;
  if (perspective !== undefined && appPlaces.moved())
    run(client, PlaceViews, { perspective, views: {} });
}
