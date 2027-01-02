// The places an application groups its views into (`Application.places`): one is in front. The
// documents stay from one to the next; the views are those of the place. A view is in the places that
// name the command that opened it (`/surface/by`), else in the one that was in front when it came. A
// workspace with several perspectives (`Perspective`) has the places of the one chosen; the views
// that were open before and that it has no place for are open still, and not shown. Kept in this
// browser, per runtime and perspective: the place in front, where the views no place names belong,
// and how each place was left.

import {
  type ApplicationPlace,
  type Perspective,
  type PlaceView,
  placeCommands,
  placeViews,
  type SavedPerspective,
} from "@statewalker/core.sdk";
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
  /** The place of each view that no place names; "": none, it came before this perspective did. */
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

const NOWHERE: ApplicationPlace = { id: "", title: "", icon: "", views: [] };

/** What `describe()` says of the places. */
export interface DescribedPlaces {
  places?: readonly ApplicationPlace[] | undefined;
  /** With two or more, each person chooses one. */
  perspectives?: readonly Perspective[] | undefined;
}

/** What the person has of their own (their workbench view). */
export interface OwnPlaces {
  /** Those people saved: theirs, and others' that are shared. */
  perspectives: readonly SavedPerspective[];
  /** By perspective: where they put views, over what its application says. */
  placed: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
}

const NO_OWN: OwnPlaces = { perspectives: [], placed: {} };

export class AppPlaces {
  #described: DescribedPlaces = {};
  #own: OwnPlaces = NO_OWN;
  /** The ids there were as the person asked to save one: the new one comes to the front. */
  #saving: readonly string[] | undefined;
  /** The open views on their way out of every place. */
  #leaves: readonly string[] = [];
  /** As their applications have them. */
  #base: readonly Perspective[] = [];
  #perspectives: readonly Perspective[] = [];
  #chosen = "";
  #list: readonly ApplicationPlace[] = [];
  #runtime = "";
  #kept: Kept = { homes: {}, left: {} };
  /** The views that were open when this perspective came; unknown until the first are told. */
  #before: Set<string> | undefined;
  /** Whether the person chose here, which what they chose elsewhere before doesn't undo. */
  #picked = false;
  /** Changes with what `of` answers. */
  #version = 0;
  readonly #listeners = new Set<() => void>();
  /** Told before the place in front changes: how it is left. */
  leaving: (() => void) | undefined;

  /** The application's places and the perspectives, as `describe()` gave them; none: the page has no
   * places. What the person has of their own is as this browser last knew it. */
  start(described: DescribedPlaces = {}, runtime = ""): void {
    this.#runtime = runtime;
    const known = this.#read(this.#ownKey);
    this.#own = isObject(known) ? { ...NO_OWN, ...(known as Partial<OwnPlaces>) } : NO_OWN;
    this.#begin(described);
  }

  #begin(described: DescribedPlaces): void {
    this.#described = described;
    [this.#base, this.#perspectives] = this.#all(described);
    this.#picked = false;
    this.#before = undefined;
    const several = this.#perspectives.length > 1;
    const kept = several ? this.#read(this.#choiceKey) : undefined;
    this.#chosen = several
      ? ((this.#perspectives.find((p) => p.id === kept) ?? this.#perspectives[0])?.id ?? "")
      : "";
    this.#load(this.current()?.places ?? []);
  }

  /** The perspectives as they were made, and as this person has them. */
  #all({
    places = [],
    perspectives = [],
  }: DescribedPlaces): [base: readonly Perspective[], now: readonly Perspective[]] {
    const { perspectives: saved, placed } = this.#own;
    const [first] = perspectives;
    // one alone is shown where the application has places
    const named =
      perspectives.length > 1 || (first && saved.length)
        ? perspectives
        : places.length
          ? [{ id: first?.id ?? "", title: first?.title ?? "", icon: first?.icon ?? "", places }]
          : [];
    const base = [...named, ...saved];
    return [
      base,
      base.map((p) => ({
        ...p,
        places: placeViews(p.places, placed[p.id]).filter((place) => place.views.length),
      })),
    ];
  }

  /** What `describe()` says now, after an install or a removal. */
  update(described: DescribedPlaces): void {
    this.#renew(described);
  }

  /** What the person has of their own now; `chosen`: the perspective they chose, which is the one they
   * save once it is kept. */
  own({ perspectives, placed }: OwnPlaces, chosen?: string | null): void {
    const own = { perspectives, placed };
    const saving = this.#saving;
    const fresh =
      saving && perspectives.find((p) => p.mine && p.id === chosen && !saving.includes(p.id));
    if (!fresh && JSON.stringify(own) === JSON.stringify(this.#own)) return;
    this.#own = own;
    this.#write(this.#ownKey, own);
    if (!fresh) {
      this.#renew(this.#described);
      return;
    }
    this.leaving?.();
    // it looks as what it was saved from
    const kept = this.#kept;
    this.#saving = undefined;
    this.#write(this.#choiceKey, fresh.id);
    this.#renew(this.#described, kept);
  }

  /** The person takes these open views out of every place: they stay open, for others, and are shown in
   * none once the places come without them. */
  out(surfaceIds: readonly string[]): void {
    this.#leaves = surfaceIds;
  }

  /** The person saves the places they see: that one comes to the front once it is there. */
  save(): void {
    this.#saving = this.#own.perspectives.map((p) => p.id);
  }

  /** `kept`: how the perspective that comes to the front looks, when it was just saved. */
  #renew(described: DescribedPlaces, kept?: Kept): void {
    const [was, picked] = [this.#chosen, this.#picked];
    const open = this.#before;
    const now = this.#all(described)[1];
    if (!kept && JSON.stringify(this.#perspectives) === JSON.stringify(now)) {
      this.#described = described;
      return;
    }
    this.leaving?.();
    this.#begin(described);
    this.#picked = picked || !!kept;
    if (kept) {
      this.#kept = kept;
      this.#save();
    }
    if (this.#leaves.length) {
      const out = Object.fromEntries(this.#leaves.map((id) => [id, ""]));
      this.#kept = { ...this.#kept, homes: { ...this.#kept.homes, ...out } };
      this.#leaves = [];
      this.#save();
    }
    // the same one still: what is open stays where it is
    if (kept || was === this.#chosen || !was || !this.#chosen) this.#before = open;
    this.#changed();
  }

  /** The perspective in front, also when it is the only one. */
  current(): Perspective | undefined {
    return this.perspective() ?? this.#perspectives[0];
  }

  /** What the person saved, or somebody shared, of the perspective in front. */
  saved(): SavedPerspective | undefined {
    return this.#own.perspectives.find((p) => p.id === this.#chosen);
  }

  /** Whether everyone here may choose a perspective that somebody saved. */
  isShared = (id: string): boolean => !!this.#own.perspectives.find((p) => p.id === id)?.shared;

  /** The places a view may stand in, as the perspective in front was made, and whether it does. */
  placesFor(command: string): { place: ApplicationPlace; has: boolean }[] {
    const id = this.current()?.id;
    return (this.#base.find((p) => p.id === id)?.places ?? []).map((place) => ({
      place,
      has: this.commands(this.#list.find((p) => p.id === place.id) ?? NOWHERE).includes(command),
    }));
  }

  /** Where the view of `command` stands once it is put in `place`, or taken out of it: what
   * `PlaceViews` is told. */
  toggled(command: string, place: string): Record<string, readonly string[]> {
    const at = this.placesFor(command)
      .filter(({ place: { id }, has }) => (id === place ? !has : has))
      .map(({ place: { id } }) => id);
    return { [command]: at };
  }

  /** Whether the person put a view elsewhere in the perspective in front. */
  moved(): boolean {
    return !!Object.keys(this.#own.placed[this.current()?.id ?? ""] ?? {}).length;
  }

  /** The views that somebody put where they stand, so that no tag takes them elsewhere. */
  without(): string[] {
    const placed = this.#own.placed[this.current()?.id ?? ""] ?? {};
    return [...new Set([...(this.saved()?.without ?? []), ...Object.keys(placed)])];
  }

  get #ownKey() {
    return `statewalker.perspectives:${this.#runtime}`;
  }
  get #choiceKey() {
    return `statewalker.perspective:${this.#runtime}`;
  }
  /** That of the workspace's own application is the one there was before there were several. */
  get #key() {
    const other = this.#chosen && this.#chosen !== this.#perspectives[0]?.id;
    return `statewalker.app-places:${this.#runtime}${other ? `:${this.#chosen}` : ""}`;
  }

  #read(key: string): unknown {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
      // storage refused, or not what was kept: each place is as at first
      return undefined;
    }
  }

  #load(list: readonly ApplicationPlace[]): void {
    this.#list = list;
    this.#kept = { homes: {}, left: {} };
    const kept = list.length ? this.#read(this.#key) : undefined;
    if (!isObject(kept)) return;
    const known = (id: unknown): id is string => list.some((p) => p.id === id);
    this.#kept = {
      ...(known(kept.front) ? { front: kept.front } : {}),
      homes: Object.fromEntries(
        entriesOf(kept.homes).filter((e): e is [string, string] => e[1] === "" || known(e[1])),
      ),
      left: Object.fromEntries(
        entriesOf(kept.left).flatMap(([key, value]) => {
          const left = leftIn(value);
          return left ? [[key, left]] : [];
        }),
      ),
    };
  }

  /** The perspectives to choose from: none when there is one only. */
  perspectives = (): readonly Perspective[] =>
    this.#perspectives.length > 1 ? this.#perspectives : [];

  /** The one whose places the page shows. */
  perspective(): Perspective | undefined {
    return this.#perspectives.length > 1
      ? this.#perspectives.find((p) => p.id === this.#chosen)
      : undefined;
  }

  /** Shows the places of another perspective, as they were left. `open`: the views open now. */
  choose(id: string, open: readonly string[]): boolean {
    const next = this.#perspectives.find((p) => p.id === id);
    if (!next) return false;
    this.#picked = true;
    if (id === this.#chosen) return false;
    this.leaving?.();
    this.#chosen = id;
    this.#write(this.#choiceKey, id);
    this.#before = new Set(open);
    this.#load(next.places);
    this.#changed();
    return true;
  }

  /** What the person chose on another page, before this one; what they choose here stays. */
  follow(id: string, open: readonly string[]): boolean {
    return !this.#picked && this.choose(id, open);
  }

  /** The perspective as its application made it, its first place in front. */
  reset(): void {
    this.#kept = { homes: {}, left: {} };
    this.#save();
    this.#changed();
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
    const home = this.#homeOf(surfaceId, by);
    return home ? [home] : [];
  }

  /** The place of a view that none of these names. One of another perspective that was open before
   * this one came has none. */
  #homeOf(surfaceId: string, by: string | undefined): string {
    const kept = this.#kept.homes[surfaceId];
    if (kept !== undefined) return kept;
    const before = by && (this.#before?.has(surfaceId) ?? true);
    return before ? "" : (this.front()?.id ?? "");
  }

  /** Shows a view that has no place in the one in front: somebody asked for it. */
  take(surfaceId: string): void {
    const at = this.front();
    if (!at) return;
    this.leaving?.();
    this.#before?.delete(surfaceId);
    this.#kept = { ...this.#kept, homes: { ...this.#kept.homes, [surfaceId]: at.id } };
    this.#save();
    this.#changed();
  }

  /** Whether a view is in the place in front; always without places. */
  has(surfaceId: string, by: string | undefined): boolean {
    return !this.on || this.of(surfaceId, by).includes(this.front()?.id ?? "");
  }

  /** The views open now: one that no place names is from now on in the place in front, until it
   * closes. `open`: with those whose data is on its way. */
  settle(
    views: readonly { id: string; by: string | undefined }[],
    open: readonly string[] = views.map(({ id }) => id),
  ): void {
    if (!this.on) return;
    this.#before = new Set(open.filter((id) => this.#before?.has(id) ?? true));
    const told = new Set(views.map(({ id }) => id));
    const homes = Object.fromEntries([
      ...entriesOf(this.#kept.homes).filter(([id]) => open.includes(id) && !told.has(id)),
      ...views
        .filter(({ by }) => !by || !this.names(by))
        .map(({ id, by }) => [id, this.#homeOf(id, by)]),
    ]) as Record<string, string>;
    if (JSON.stringify(homes) === JSON.stringify(this.#kept.homes)) return;
    this.#kept = { ...this.#kept, homes };
    this.#save();
  }

  /** Whether a place names the command that opens a view. */
  names = (by: string) => this.#list.some((p) => this.commands(p).includes(by));

  /** Brings a place to the front. */
  enter(id: string): void {
    if (id === this.front()?.id || !this.#list.some((p) => p.id === id)) return;
    this.leaving?.();
    this.#kept = { ...this.#kept, front: id };
    this.#save();
    this.#changed();
  }

  #changed(): void {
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
    this.#write(this.#key, this.#kept);
  }

  #write(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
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

/** What the View menu has for the perspective; no place has this id. */
export const PERSPECTIVE_GROUP = "places.:perspective";

/** The View menu with a submenu for each place, its views in their order, and one in it for those
 * that open as tabs; each view once, in the first place that names it. The views that no place names
 * are in one more, `others`, under their groups' names, and what one does with the perspective is in
 * its own; any other entry stays in its own group. */
export function menuOfPlaces<M extends { items: readonly Entry[]; groups?: unknown }>(
  menu: M,
  places: readonly ApplicationPlace[],
  locale: string,
  titles: { others: string; perspective: string },
): M {
  if (!places.length) return menu;
  const at = new Map<string, { group: string; order: number }>();
  const groups: MenuGroupModel[] = [
    { id: "places" },
    { id: PERSPECTIVE_GROUP, title: titles.perspective, icon: "layout-grid", submenu: true },
  ];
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
  const own = (menu.groups ?? []) as (MenuGroupModel & { takes?: readonly string[] })[];
  const ofViews = own.filter((g) => g.takes?.length);
  groups.push({ id: "places.others", title: titles.others, icon: "blocks", submenu: true });
  for (const { id, title } of ofViews)
    groups.push({ id: `places.others.${id}`, ...(title ? { title } : {}) });
  const elsewhere = (group: string | undefined) =>
    ofViews.some((g) => g.id === group) ? { group: `places.others.${group}` } : {};
  return {
    ...menu,
    groups: [...groups, ...own],
    items: menu.items.map((item) => ({
      ...item,
      ...(at.get(item.command) ?? elsewhere(item.group)),
    })),
  };
}
