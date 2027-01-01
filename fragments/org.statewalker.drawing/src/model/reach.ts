// Where a grabbed point can go, as plain data. The server works out the states a gesture can reach;
// the page follows the pointer through them without asking again. The ways to say it, and how they
// answer, are those of Dragology (MIT): vary, closest with its stickiness, and states to snap to.

import type { Point } from "./matrix.js";

/** The state of a gesture: how far, how large, how turned. */
export type State = Readonly<Record<string, number>>;
type Numbers = readonly number[];
/** From where to where; null: no end. */
type Limits = readonly [least: number | null, most: number | null];

/** What can be reached. The numbers of a state are in the order of `keys`. */
export type Reach =
  /** All of a line or a plane: from `at` by any amounts of `by`, within `limits`. */
  | {
      type: "flat";
      keys: readonly string[];
      at: Numbers;
      state: Numbers;
      by: readonly Numbers[];
      stateBy: readonly Numbers[];
      limits: readonly Limits[];
    }
  /** States at points: just these, or a curve through them (`joined`). */
  | {
      type: "points";
      keys: readonly string[];
      at: readonly Numbers[];
      states: readonly Numbers[];
      joined: boolean;
    }
  /** The nearest of them; the one taken before stays until another is nearer by `stick`. */
  | { type: "closest"; of: readonly Reach[]; stick: number }
  /** Pulled to lines of other objects that are nearer than `far`. */
  | { type: "snap"; of: Reach; far: number; x: Lines; y: Lines };
/** The lines there are, and where the moved box has its own, in one direction. */
export interface Lines {
  own: Numbers;
  at: Numbers;
}

export interface Found {
  state: State;
  /** The lines it was pulled to. */
  lines: { x?: number; y?: number }[];
  /** How far the pointer is from it. */
  gap: number;
  /** Which of the choices it is in, for the next time. */
  way: string;
}

const round = (v: number) => Number(v.toPrecision(9));
const clamp = (v: number, [least, most]: Limits) =>
  Math.min(most ?? Number.POSITIVE_INFINITY, Math.max(least ?? Number.NEGATIVE_INFINITY, v));
/** `from` and so much of each of `by`. */
const sum = (from: number, by: readonly Numbers[], amounts: Numbers, i: number) =>
  amounts.reduce((all, amount, j) => all + amount * (by[j]?.[i] ?? 0), from);

/** Says what can be reached; `grab` is where a state puts the grabbed point, `fine` the error in it
 * that nobody sees. */
export class Reaches<S extends State> {
  constructor(
    readonly grab: (state: S) => Point,
    readonly fine: number,
  ) {}

  #at(state: S): number[] {
    const { x, y } = this.grab(state);
    return [round(x), round(y)];
  }
  #points(states: readonly S[], joined: boolean): Reach {
    const keys = Object.keys(states[0] ?? {});
    return {
      type: "points",
      keys,
      at: states.map((s) => this.#at(s)),
      states: states.map((s) => keys.map((k) => round(s[k] as number))),
      joined,
    };
  }

  /** What `state` makes of one number or two, where the grabbed point goes straight with each. */
  flat(from: Numbers, state: (amounts: Numbers) => S, limits: readonly Limits[] = []): Reach {
    const start = state(from);
    const keys = Object.keys(start);
    const values = (s: S) => [...this.#at(s), ...keys.map((k) => s[k] as number)];
    const at = values(start);
    const by = from.map((v, i) => {
      // a step that stays within the limits
      const [least, most] = limits[i] ?? [null, null];
      const room = Math.max(1, Math.abs(v));
      const step = most === null || v + room <= most ? room : -Math.min(room, v - (least ?? -room));
      const then = values(state(from.with(i, v + step)));
      return then.map((value, j) => (value - (at[j] as number)) / step);
    });
    return {
      type: "flat",
      keys,
      at: at.slice(0, 2),
      state: at.slice(2).map(round),
      by: by.map((b) => b.slice(0, 2).map(round)),
      stateBy: by.map((b) => b.slice(2).map(round)),
      limits: from.map((v, i): Limits => {
        const [least, most] = limits[i] ?? [null, null];
        return [least === null ? null : round(least - v), most === null ? null : round(most - v)];
      }),
    };
  }

  /** What `state` makes of one number between two: the grabbed point goes along a curve. */
  curve(least: number, most: number, state: (amount: number) => S): Reach {
    const states: S[] = [state(least)];
    const cut = (from: number, a: Point, to: number, b: Point, deep: number) => {
      const middle = (from + to) / 2;
      const m = this.grab(state(middle));
      const off = Math.hypot(m.x - (a.x + b.x) / 2, m.y - (a.y + b.y) / 2);
      if (deep < 3 || (deep < 12 && off > this.fine)) {
        cut(from, a, middle, m, deep + 1);
        cut(middle, m, to, b, deep + 1);
      } else states.push(state(to));
    };
    cut(least, this.grab(state(least)), most, this.grab(state(most)), 0);
    return this.#points(states, true);
  }

  /** Just these states. */
  only = (states: readonly S[]): Reach => this.#points(states, false);
  closest = (of: readonly Reach[], stick = 0): Reach => ({ type: "closest", of, stick });
  snap = (of: Reach, far: number, x: Lines, y: Lines): Reach => ({ type: "snap", of, far, x, y });
}

/** How much of `by` leads from `from` the nearest to `p`. */
function along(p: Point, [x = 0, y = 0]: Numbers, [dx = 0, dy = 0]: Numbers): number {
  const long = dx * dx + dy * dy;
  return long ? ((p.x - x) * dx + (p.y - y) * dy) / long : 0;
}
const stateOf = (keys: readonly string[], values: Numbers): State =>
  Object.fromEntries(keys.map((key, i) => [key, values[i] as number]));

function onFlat(r: Extract<Reach, { type: "flat" }>, p: Point): Found {
  const { at, by, limits } = r;
  const place = (amounts: Numbers): Point => ({
    x: sum(at[0] as number, by, amounts, 0),
    y: sum(at[1] as number, by, amounts, 1),
  });
  const gapOf = (amounts: Numbers) => {
    const q = place(amounts);
    return Math.hypot(q.x - p.x, q.y - p.y);
  };
  const [a, b] = by as [Numbers, Numbers | undefined];
  const [la, lb] = limits as [Limits, Limits];
  let amounts: Numbers;
  if (!b) amounts = [clamp(along(p, at, a), la)];
  else {
    const [ax, ay, bx, by_] = [a[0], a[1], b[0], b[1]] as [number, number, number, number];
    const size = ax * by_ - ay * bx;
    const [x, y] = [p.x - (at[0] as number), p.y - (at[1] as number)];
    amounts = [(x * by_ - y * bx) / size, (ax * y - ay * x) / size];
    const out = amounts.some((v, i) => clamp(v, limits[i] as Limits) !== v);
    if (!size || out) {
      // out of its limits, the nearest place is on one of the edges
      const edge = (v: number, [fx, fy]: Numbers, other: Numbers, its: Limits) =>
        clamp(
          along(
            p,
            [(at[0] as number) + v * (fx as number), (at[1] as number) + v * (fy as number)],
            other,
          ),
          its,
        );
      const edges: Numbers[] = [
        ...la.filter((v) => v !== null).map((v) => [v, edge(v, a, b, lb)]),
        ...lb.filter((v) => v !== null).map((v) => [edge(v, b, a, la), v]),
      ];
      amounts = edges.sort((m, n) => gapOf(m) - gapOf(n))[0] ?? [clamp(along(p, at, a), la), 0];
    }
  }
  const values = r.state.map((v, i) => sum(v, r.stateBy, amounts, i));
  return { state: stateOf(r.keys, values), lines: [], gap: gapOf(amounts), way: "" };
}

function onPoints(r: Extract<Reach, { type: "points" }>, p: Point): Found {
  let [gap, from, part] = [Number.POSITIVE_INFINITY, 0, 0];
  const see = (i: number, t: number, [x = 0, y = 0]: Numbers) => {
    const its = Math.hypot(x - p.x, y - p.y);
    if (its < gap) [gap, from, part] = [its, i, t];
  };
  for (const [i, a] of r.at.entries()) {
    const b = r.at[i + 1];
    if (!r.joined || !b) {
      see(i, 0, a);
      continue;
    }
    const by = [0, 1].map((j) => (b[j] as number) - (a[j] as number));
    const t = clamp(along(p, a, by), [0, 1]);
    see(
      i,
      t,
      by.map((v, j) => (a[j] as number) + v * t),
    );
  }
  const a = r.states[from] as Numbers;
  const b = r.states[from + 1] ?? a;
  const values = a.map((v, i) => v + ((b[i] as number) - v) * part);
  return { state: stateOf(r.keys, values), lines: [], gap, way: String(from) };
}

/** The states' names of how far something goes right and down. */
const ACROSS = { x: "dx", y: "dy" } as const;
/** Whether it can go that way at all. */
function goes(r: Reach, key: string): boolean {
  return r.type === "flat" && r.stateBy.some((by) => by[r.keys.indexOf(key)]);
}

/** The state that is nearest to the pointer. `last`: the way taken before. */
export function follow(r: Reach, p: Point, last = ""): Found {
  if (r.type === "flat") return onFlat(r, p);
  if (r.type === "points") return onPoints(r, p);
  if (r.type === "closest") {
    const [was = "", ...deeper] = last.split("/");
    let best: Found | undefined;
    let least = Number.POSITIVE_INFINITY;
    for (const [i, one] of r.of.entries()) {
      const same = was === String(i);
      const found = follow(one, p, same ? deeper.join("/") : "");
      const gap = found.gap - (same ? r.stick : 0);
      if (gap >= least) continue;
      least = gap;
      best = { ...found, way: `${i}/${found.way}` };
    }
    return best as Found;
  }
  const found = follow(r.of, p, last);
  const taken = r.of.type === "closest" ? r.of.of[Number(found.way.split("/")[0])] : r.of;
  const state: Record<string, number> = { ...found.state };
  const lines: Found["lines"] = [];
  for (const way of ["x", "y"] as const) {
    const key = ACROSS[way];
    if (!taken || !goes(taken, key)) continue;
    let [by, line] = [r.far, undefined as number | undefined];
    for (const own of r[way].own)
      for (const at of r[way].at) {
        const off = at - own - (state[key] as number);
        if (Math.abs(off) < Math.abs(by)) [by, line] = [off, at];
      }
    if (line === undefined) continue;
    state[key] = (state[key] as number) + by;
    lines.push({ [way]: line });
  }
  return { ...found, state, lines };
}
