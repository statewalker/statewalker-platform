// The places an application groups its views into (`Application.places`): one is in front. The
// documents stay from one to the next; the views are those of the place. A view is in the places that
// name the command that opened it (`/surface/by`), else in the one that was in front when it came. Kept in this browser, per runtime: the place in front, where the views
// no place names belong, and how each place was left.

import { type ApplicationPlace, type PlaceView, placeCommands } from "@statewalker/core.sdk";
import type { ViewPlace } from "@statewalker/core.sdk/views";
import type { DeviceMode } from "./layouts.js";
import type { MenuGroupModel } from "./menus.js";
import { SIDES, type Side } from "./sides.js";
import { CHOSEN_ZONES, type ChosenZone } from "./view-place.js";

/** How a place was left: its views, in their order. */
export interface LeftPlace {
  views: { id: string; zone: ChosenZone }[];
  /** The view in front at each side. */
  front: string[];
  /** How wide each side was; how high, below. */
  sizes: Partial<Record<Side, number>>;
  folded: Side[];
  /** The document in front. */
  document?: string | undefined;
}

interface Kept {
  front?: string;
  /** The place of each view that no place names. */
  homes: Record<string, string>;
  left: Record<string, LeftPlace>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** `value` as an arrangement, without what is not one. */
function leftIn(value: unknown): LeftPlace | undefined {
  if (!isObject(value) || !Array.isArray(value.views)) return undefined;
  const { views, front, sizes, folded, document } = value;
  const texts = (list: unknown) =>
    Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
  return {
    views: views.filter(
      (v): v is LeftPlace["views"][number] =>
        isObject(v) && typeof v.id === "string" && CHOSEN_ZONES.includes(v.zone as ChosenZone),
    ),
    front: texts(front),
    sizes: Object.fromEntries(
      Object.entries(isObject(sizes) ? sizes : {}).filter(
        ([side, size]) => SIDES.includes(side as Side) && Number.isFinite(size),
      ),
    ),
    folded: texts(folded).filter((side): side is Side => SIDES.includes(side as Side)),
    ...(typeof document === "string" ? { document } : {}),
  };
}

const entriesOf = (value: unknown) => Object.entries(isObject(value) ? value : {});

export class AppPlaces {
  #list: readonly ApplicationPlace[] = [];
  #key = "";
  #kept: Kept = { homes: {}, left: {} };
  /** Changes with what `of` answers. */
  #version = 0;
  readonly #listeners = new Set<() => void>();
  /** Told before the place in front changes: how it is left. */
  leaving: (() => void) | undefined;

  /** The application's places, as `describe()` gave them; none: the page has no places. */
  start(list: readonly ApplicationPlace[] = [], runtime = ""): void {
    this.#list = list;
    this.#key = `statewalker.app-places:${runtime}`;
    this.#kept = { homes: {}, left: {} };
    if (!list.length) return;
    try {
      const kept = JSON.parse(localStorage.getItem(this.#key) ?? "{}");
      const known = (id: unknown): id is string => list.some((p) => p.id === id);
      this.#kept = {
        ...(known(kept?.front) ? { front: kept.front } : {}),
        homes: Object.fromEntries(
          entriesOf(kept?.homes).filter((e): e is [string, string] => known(e[1])),
        ),
        left: Object.fromEntries(
          entriesOf(kept?.left).flatMap(([key, value]) => {
            const left = leftIn(value);
            return left ? [[key, left]] : [];
          }),
        ),
      };
    } catch {
      // storage refused, or not what was kept: each place is as at first
    }
  }

  get on(): boolean {
    return this.#list.length > 0;
  }
  list = (): readonly ApplicationPlace[] => this.#list;

  /** The place in front. */
  front(): ApplicationPlace | undefined {
    return this.#list.find((p) => p.id === this.#kept.front) ?? this.#list[0];
  }

  /** The commands of the views of a place: of the one in front. */
  commands(place = this.front()): string[] {
    return (place?.views ?? []).flatMap(placeCommands);
  }

  /** Where the place in front, else the first that names it, would like the view of the command `by`
   * to open. */
  wishes(by: string | undefined): readonly ViewPlace[] {
    const views = [this.front(), ...this.#list].flatMap((p) => p?.views ?? []);
    for (const view of by ? views : [])
      if (by && typeof view === "object" && view.place && placeCommands(view).includes(by))
        return [view.place].flat();
    return [];
  }

  /** The places a view is in; `by`: the command that opened it, when a place names it. */
  of(surfaceId: string, by: string | undefined): string[] {
    const named = by ? this.#list.filter((p) => this.commands(p).includes(by)) : [];
    if (named.length) return named.map((p) => p.id);
    const home = this.#kept.homes[surfaceId] ?? this.front()?.id;
    return home ? [home] : [];
  }

  /** Whether a view is in the place in front; always without places. */
  has(surfaceId: string, by: string | undefined): boolean {
    return !this.on || this.of(surfaceId, by).includes(this.front()?.id ?? "");
  }

  /** The views open now: one that no place names is from now on in the place in front, until it
   * closes. */
  settle(views: readonly { id: string; by: string | undefined }[]): void {
    if (!this.on) return;
    const homes = Object.fromEntries(
      views
        .filter(({ by }) => !by)
        .map(({ id }) => [id, this.#kept.homes[id] ?? this.front()?.id ?? ""]),
    );
    if (JSON.stringify(homes) === JSON.stringify(this.#kept.homes)) return;
    this.#kept = { ...this.#kept, homes };
    this.#save();
  }

  /** Brings a place to the front. */
  enter(id: string): void {
    if (id === this.front()?.id || !this.#list.some((p) => p.id === id)) return;
    this.leaving?.();
    this.#kept = { ...this.#kept, front: id };
    this.#save();
    this.#version++;
    for (const l of this.#listeners) l();
  }

  /** How the place in front is arranged, for when it comes back. */
  leave(mode: DeviceMode, left: LeftPlace): void {
    const at = this.front();
    if (!at) return;
    this.#kept = { ...this.#kept, left: { ...this.#kept.left, [`${mode}:${at.id}`]: left } };
    this.#save();
  }

  /** How the place in front was left. */
  left(mode: DeviceMode): LeftPlace | undefined {
    return this.#kept.left[`${mode}:${this.front()?.id}`];
  }

  #save(): void {
    try {
      localStorage.setItem(this.#key, JSON.stringify(this.#kept));
    } catch {
      // storage refused or full: kept while the page is open
    }
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  readonly version = (): number => this.#version;
}

export const appPlaces = new AppPlaces();

/** A text the application gives in one language or several, in `locale`: its text of that language,
 * else its English one, else the first. */
export function inLocale(
  text: string | Record<string, string> | undefined,
  locale: string,
): string | undefined {
  if (!text || typeof text === "string") return text;
  const [language = ""] = locale.split("-");
  return text[locale] ?? text[language] ?? text.en ?? Object.values(text)[0];
}

/** A menu entry, as far as the places read it. */
interface Entry {
  command: string;
  group?: string;
  order?: number;
}

/** The View menu with a submenu for each place, its views in their order, and one in it for those
 * that open as tabs; each view once, in the first place that names it. What no place names stays in
 * its own group. */
export function menuOfPlaces<M extends { items: readonly Entry[]; groups?: unknown }>(
  menu: M,
  places: readonly ApplicationPlace[],
  locale: string,
): M {
  if (!places.length) return menu;
  const at = new Map<string, { group: string; order: number }>();
  const groups: MenuGroupModel[] = [{ id: "places" }];
  for (const { id, title, icon, views } of places) {
    const group = `places.${id}`;
    groups.push({ id: group, title: inLocale(title, locale) ?? id, icon, submenu: true });
    views.forEach((view: PlaceView, i) => {
      const tabs = typeof view === "object" && "tabs" in view ? view : undefined;
      const own = tabs ? `${group}.${i}` : group;
      if (tabs)
        groups.push({
          id: own,
          title: inLocale(tabs.title, locale) ?? "",
          icon: tabs.icon,
          submenu: true,
        });
      placeCommands(view).forEach((command, n) => {
        if (!at.has(command)) at.set(command, { group: own, order: i * 100 + n });
      });
    });
  }
  return {
    ...menu,
    groups: [...groups, ...((menu.groups ?? []) as MenuGroupModel[])],
    items: menu.items.map((item) => ({ ...item, ...at.get(item.command) })),
  };
}
