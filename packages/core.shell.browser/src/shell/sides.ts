// The page's sides: the columns of the dock at the start and at the end of its centre. Each folds
// away and comes back as wide as it was. What stands at a side is read from where it is drawn, so
// a view the person dragged there folds with the others.

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import type { TextDirection } from "./direction.js";

export type Side = "start" | "end";
const SIDES: readonly Side[] = ["start", "end"];

/** Where a group of the dock is drawn, and whether it is of the centre. */
export interface Drawn {
  id: string;
  left: number;
  right: number;
  main: boolean;
}

/** The groups at each side of the centre: those that end before it starts, or start after it ends.
 * One above or below the centre is at no side; without a centre nothing is. */
export function sidesOf(groups: readonly Drawn[], dir: TextDirection): Record<Side, string[]> {
  const main = groups.filter((g) => g.main);
  const from = Math.min(...main.map((g) => g.left));
  const to = Math.max(...main.map((g) => g.right));
  // the lines between groups are drawn over their edges
  const left = main.length ? groups.filter((g) => !g.main && g.right <= from + 2) : [];
  const right = main.length ? groups.filter((g) => !g.main && g.left >= to - 2) : [];
  const ids = (found: readonly Drawn[]) => found.map((g) => g.id);
  return dir === "rtl"
    ? { start: ids(right), end: ids(left) }
    : { start: ids(left), end: ids(right) };
}

/** What is folded away: its groups, and how wide each was. */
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
    this.#changed();
  }

  #groups(side: Side): DockviewGroupPanel[] {
    const api = this.#api;
    if (!api) return [];
    const drawn = api.groups
      .filter((g) => g.api.location.type === "grid" && g.api.isVisible)
      .map((g) => {
        const { left, right } = g.element.getBoundingClientRect();
        return { id: g.id, left, right, main: this.#isMain(g) };
      });
    const ids = sidesOf(drawn, this.#dir)[side];
    return api.groups.filter((g) => ids.includes(g.id));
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
      [side]: Object.fromEntries(groups.map((g) => [g.id, g.api.width])),
    };
    const active = api.activeGroup;
    for (const group of groups) setVisible(group, false);
    // the keys go to what is still in view
    if (active && groups.includes(active))
      api.groups.find((g) => g.api.isVisible && this.#isMain(g))?.activePanel?.api.setActive();
    this.#changed();
  }

  unfold(side: Side) {
    const widths = this.#folded[side];
    const api = this.#api;
    if (!api || !widths) return;
    const { [side]: _, ...rest } = this.#folded;
    this.#folded = rest;
    const groups = api.groups.filter((g) => g.id in widths);
    for (const group of groups) setVisible(group, true);
    // DockView gives a column of several groups another width: each takes its own again
    for (const group of groups) {
      const width = widths[group.id];
      if (width) group.api.setSize({ width });
    }
    this.#changed();
  }

  /** Unfolds the side the group is folded at, if it is: something in it is asked for. */
  reveal(group: string | undefined) {
    const side = SIDES.find((s) => group !== undefined && group in (this.#folded[s] ?? {}));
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
  readonly stateOf = (side: Side) => this.#state.split(",")[side === "start" ? 0 : 1] ?? "";
}

export const pageSides = new Sides();
