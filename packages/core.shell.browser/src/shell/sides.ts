// The page's sides: the columns of the dock at the start and at the end of its centre, and what is
// below it. Each folds away and comes back as large as it was. What stands at a side is read from where it is drawn, so
// a view the person dragged there folds with the others.

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import type { TextDirection } from "./direction.js";

/** A column beside the centre. */
export type Column = "start" | "end";
export type Side = Column | "below";
export const SIDES: readonly Side[] = ["start", "end", "below"];

/** Where a group of the dock is drawn, and whether it is of the centre. */
export interface Drawn {
  id: string;
  left: number;
  right: number;
  top?: number;
  bottom?: number;
  main: boolean;
}

/** The groups at each side of the centre: those that end before it starts, or start after it ends.
 * One under all of the centre is below it; one above is at no side; without a centre nothing is. */
export function sidesOf(groups: readonly Drawn[], dir: TextDirection): Record<Side, string[]> {
  const main = groups.filter((g) => g.main);
  const from = Math.min(...main.map((g) => g.left));
  const to = Math.max(...main.map((g) => g.right));
  // the lines between groups are drawn over their edges
  const left = main.length ? groups.filter((g) => !g.main && g.right <= from + 2) : [];
  const right = main.length ? groups.filter((g) => !g.main && g.left >= to - 2) : [];
  const down = Math.max(...main.map((g) => g.bottom ?? 0));
  const beside = new Set([...left, ...right]);
  const under = main.length
    ? groups.filter((g) => !g.main && !beside.has(g) && down > 0 && (g.top ?? 0) >= down - 2)
    : [];
  const ids = (found: readonly Drawn[]) => found.map((g) => g.id);
  return dir === "rtl"
    ? { start: ids(right), end: ids(left), below: ids(under) }
    : { start: ids(left), end: ids(right), below: ids(under) };
}

/** The narrowest a column gets. */
const NARROW = 100;

/** The widths of the dock's columns in `total`: one at a side takes its own, and those of the
 * centre share the rest as they shared it. Too narrow for that, the sides give way. */
export function shareWidth(
  columns: readonly { width: number; main: boolean }[],
  total: number,
): number[] {
  const sum = (main: boolean) =>
    columns.reduce((n, c) => (c.main === main ? n + c.width : n), 0) || 1;
  const centre = columns.filter((c) => c.main).length;
  if (!centre) return columns.map((c) => (c.width * total) / sum(false));
  const rest = Math.max(total - (centre < columns.length ? sum(false) : 0), centre * NARROW);
  const sides = Math.min(1, (total - rest) / sum(false));
  return columns.map((c) => c.width * (c.main ? rest / sum(true) : sides));
}

/** What is folded away: its groups, and how wide each was (how high, below). */
export type Folded = Partial<Record<Side, Record<string, number>>>;

/** What was kept as `Folded`, if it is that. */
export function foldedIn(kept: unknown): Folded {
  const given = (kept ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    SIDES.flatMap((side) => {
      const groups = given[side];
      if (!groups || typeof groups !== "object") return [];
      const widths = Object.entries(groups).filter(([, width]) => Number.isFinite(width));
      return widths.length ? [[side, Object.fromEntries(widths)]] : [];
    }),
  );
}

/** Shows or hides a group: DockView makes a hidden one 0 px wide, and what is in it must not take
 * the focus either. */
function setVisible(group: DockviewGroupPanel, visible: boolean) {
  group.api.setVisible(visible);
  group.element.style.visibility = visible ? "" : "hidden";
}

export class Sides {
  #api: DockviewApi | undefined;
  #dir: TextDirection = "ltr";
  #isMain: (group: DockviewGroupPanel) => boolean = () => false;
  #folded: Folded = {};
  #listeners = new Set<() => void>();
  /** Which sides there are, and which are folded: the same text while nothing changed. */
  #state = "";

  /** Follows the dock `api`; `isMain`: whether a group is of the centre. */
  connect(
    api: DockviewApi,
    dir: TextDirection,
    isMain: (group: DockviewGroupPanel) => boolean,
  ): () => void {
    this.#api = api;
    this.#dir = dir;
    this.#isMain = isMain;
    this.#folded = {};
    const off = api.onDidLayoutChange(() => this.#changed());
    this.#changed();
    return () => {
      off.dispose();
      if (this.#api !== api) return;
      this.#api = undefined;
      // nothing is folded where there is no dock (a phone's page)
      this.#folded = {};
      this.#changed();
    };
  }

  /** What was folded in the arrangement the dock was just drawn from. */
  restore(folded: Folded) {
    this.#folded = folded;
    // nothing stays out of view that no button would bring back
    const kept = SIDES.flatMap((side) => Object.keys(folded[side] ?? {}));
    for (const group of this.#api?.groups ?? [])
      if (!group.api.isVisible) setVisible(group, !kept.includes(group.id));
    this.#toCentre();
    this.#changed();
  }

  #groups(side: Side): DockviewGroupPanel[] {
    const api = this.#api;
    if (!api) return [];
    const drawn = api.groups
      .filter((g) => g.api.location.type === "grid" && g.api.isVisible)
      .map((g) => {
        const { left, right, top, bottom } = g.element.getBoundingClientRect();
        return { id: g.id, left, right, top, bottom, main: this.#isMain(g) };
      });
    const ids = sidesOf(drawn, this.#dir)[side];
    return api.groups.filter((g) => ids.includes(g.id));
  }

  /** Shows or hides groups, the other columns at the sides as wide as they were: DockView would
   * give the space to the last column, or take it there. `widths`: those of the groups that come
   * back. */
  #change(change: () => void, widths: Record<string, number> = {}) {
    const shown = () =>
      (this.#api?.groups ?? []).filter((g) => g.api.location.type === "grid" && g.api.isVisible);
    const before = new Map(shown().map((g) => [g.id, g.api.width]));
    change();
    let end = Number.NEGATIVE_INFINITY;
    const columns = shown()
      .map((group) => ({ group, rect: group.element.getBoundingClientRect() }))
      .sort((a, b) => a.rect.left - b.rect.left)
      // of groups one above the other, one of the centre tells the width, else the first
      .reduce<{ group: DockviewGroupPanel; rect: DOMRect; main: boolean }[]>((found, next) => {
        const main = this.#isMain(next.group);
        const last = found.at(-1);
        if (!last || next.rect.left >= end - 2) found.push({ ...next, main });
        else if (main && !last.main && next.rect.left <= last.rect.left + 2)
          found[found.length - 1] = { ...next, main };
        end = Math.max(end, next.rect.right);
        return found;
      }, [])
      .map(({ group, main }) => ({
        group,
        main,
        width: widths[group.id] ?? before.get(group.id) ?? group.api.width,
      }));
    const total = columns.reduce((n, { group }) => n + group.api.width, 0);
    const wanted = shareWidth(columns, total);
    const changes = columns
      .map(({ group }, i) => ({ group, width: Math.round(wanted[i] ?? 0) }))
      // the ones that get narrower first: they make the room
      .sort((a, b) => a.width - a.group.api.width - (b.width - b.group.api.width));
    // the last column takes what each change leaves: once more when it had not enough
    for (let pass = 0; pass < 3; pass++) {
      const wrong = changes.filter((c) => Math.abs(c.group.api.width - c.width) > 1);
      if (!wrong.length) break;
      for (const { group, width } of wrong) group.api.setSize({ width });
    }
  }

  /** What is folded now, to keep with the arrangement. */
  folded(): Folded {
    return this.#folded;
  }

  isFolded(side: Side): boolean {
    return !!this.#folded[side];
  }

  /** Whether there is something at `side`, shown or folded. */
  has(side: Side): boolean {
    return this.isFolded(side) || this.#groups(side).length > 0;
  }

  toggle(side: Side) {
    if (this.isFolded(side)) this.unfold(side);
    else this.fold(side);
  }

  fold(side: Side) {
    const groups = this.#groups(side);
    const api = this.#api;
    if (!api || !groups.length) return;
    this.#folded = {
      ...this.#folded,
      [side]: Object.fromEntries(
        groups.map((g) => [g.id, side === "below" ? g.api.height : g.api.width]),
      ),
    };
    const hide = () => {
      for (const group of groups) setVisible(group, false);
    };
    if (side === "below") hide();
    else this.#change(hide);
    this.#toCentre();
    this.#changed();
  }

  /** The keys, and what the menus act on, go to what is still in view: from a group out of view, to
   * the centre. */
  #toCentre() {
    const api = this.#api;
    if (!api?.activeGroup || api.activeGroup.api.isVisible) return;
    api.groups.find((g) => g.api.isVisible && this.#isMain(g))?.activePanel?.api.setActive();
  }

  /** Folds away a group just added at `side`, before it is seen; `size`: how wide it is to be, or
   * how high, below. */
  foldNew(side: Side, group: DockviewGroupPanel, size?: number) {
    if (group.id in (this.#folded[side] ?? {})) return;
    const own = side === "below" ? group.api.height : group.api.width;
    this.#folded = {
      ...this.#folded,
      [side]: { ...this.#folded[side], [group.id]: size ?? own },
    };
    this.#change(() => setVisible(group, false));
    this.#toCentre();
    this.#changed();
  }

  unfold(side: Side) {
    const widths = this.#folded[side];
    const api = this.#api;
    if (!api || !widths) return;
    const { [side]: _, ...rest } = this.#folded;
    this.#folded = rest;
    const groups = api.groups.filter((g) => g.id in widths);
    if (side === "below")
      for (const group of groups) {
        setVisible(group, true);
        group.api.setSize({ height: widths[group.id] ?? group.api.height });
      }
    else
      this.#change(() => {
        for (const group of groups) setVisible(group, true);
      }, widths);
    this.#changed();
  }

  /** The side a group is at, shown or folded; undefined in the centre. */
  at(group: string): Side | undefined {
    return this.#sideOf(group) ?? SIDES.find((s) => this.#groups(s).some((g) => g.id === group));
  }

  #sideOf(group: string | undefined): Side | undefined {
    return SIDES.find((s) => group !== undefined && group in (this.#folded[s] ?? {}));
  }

  /** A view came to the front that nobody asked for (the one before it closed): from a folded side,
   * a view of the centre takes its place. Whether it did. */
  keepOut(group: string): boolean {
    if (!this.#sideOf(group)) return false;
    const shown = this.#api?.groups.find((g) => g.api.isVisible && this.#isMain(g));
    shown?.activePanel?.api.setActive();
    return !!shown?.activePanel;
  }

  /** Unfolds the side the group is folded at, if it is: something in it is asked for. */
  reveal(group: string | undefined) {
    const side = this.#sideOf(group);
    if (side) this.unfold(side);
  }

  #changed() {
    const api = this.#api;
    if (api) {
      // a folded group whose views closed is no more
      for (const side of SIDES) {
        const groups = Object.entries(this.#folded[side] ?? {}).filter(([id]) => api.getGroup(id));
        const { [side]: was, ...rest } = this.#folded;
        if (!was || groups.length === Object.keys(was).length) continue;
        this.#folded = groups.length ? { ...rest, [side]: Object.fromEntries(groups) } : rest;
      }
      // the centre is empty: what is folded is all there is
      if (!api.groups.some((g) => g.api.isVisible))
        for (const side of SIDES) if (this.isFolded(side)) return this.unfold(side);
    }
    const state = SIDES.map((s) =>
      this.isFolded(s) ? "folded" : this.has(s) ? "open" : "",
    ).join();
    if (state === this.#state) return;
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  /** How `side` is: "open", "folded", or "" when nothing is there. */
  readonly stateOf = (side: Side) => this.#state.split(",")[SIDES.indexOf(side)] ?? "";
}

export const pageSides = new Sides();
