// The points of a path and their handles, changed one at a time. Nothing here changes what it is
// given: a path that changed is another one.

import type { Point } from "./matrix.js";
import { type Anchor, flat, pieces as opsOf, type Piece } from "./outline.js";

/** A point of a path: the piece it is in, and its place there. */
export type Spot = readonly [piece: number, point: number];
/** What of a point is grabbed: itself, or the handle of the curve that comes or that goes on. */
export type Grip = "point" | "in" | "out";

/** With so many digits that nobody sees the rest. */
const short = (v: number) => Number(v.toPrecision(10)) + 0;
const pair = (x: number, y: number) => [short(x), short(y)] as const;
const none = (v: readonly number[] | undefined) => !v || (!v[0] && !v[1]);

const changed = (
  all: readonly Piece[],
  [piece, point]: Spot,
  by: (anchor: Anchor) => Anchor,
): Piece[] =>
  all.map((its, i) =>
    i === piece ? { ...its, points: its.points.map((p, j) => (j === point ? by(p) : p)) } : its,
  );
const anchorAt = (all: readonly Piece[], [piece, point]: Spot): Anchor | undefined =>
  all[piece]?.points[point];

/** An anchor without handles of no length. */
const trim = ({ x, y, in: from, out }: Anchor): Anchor => ({
  x: short(x),
  y: short(y),
  ...(!none(from) && { in: from as readonly number[] }),
  ...(!none(out) && { out: out as readonly number[] }),
});

/** Whether the curve goes straight through the point. */
export function isSmooth({ in: from, out }: Anchor): boolean {
  if (none(from) || none(out)) return false;
  const [[a = 0, b = 0], [c = 0, d = 0]] = [from as readonly number[], out as readonly number[]];
  const long = Math.hypot(a, b) * Math.hypot(c, d);
  return Math.abs(a * d - b * c) < 1e-3 * long && a * c + b * d < 0;
}

/** Where a grip is, in the path's own coordinates. */
export function gripAt(all: readonly Piece[], grip: Grip, spot: Spot): Point | undefined {
  const anchor = anchorAt(all, spot);
  if (!anchor) return undefined;
  const [dx = 0, dy = 0] = (grip === "point" ? undefined : anchor[grip]) ?? [];
  return { x: anchor.x + dx, y: anchor.y + dy };
}

/** A grip moved by `dx`, `dy`. Where the curve goes straight through, the handle across turns with
 * the one that is moved, unless it is moved `alone`. */
export function gripMoved(
  all: readonly Piece[],
  grip: Grip,
  spot: Spot,
  [dx, dy]: readonly [number, number],
  alone = false,
): Piece[] {
  return changed(all, spot, (anchor) => {
    if (grip === "point") return trim({ ...anchor, x: anchor.x + dx, y: anchor.y + dy });
    const [x = 0, y = 0] = anchor[grip] ?? [];
    const now = pair(x + dx, y + dy);
    const across = grip === "in" ? "out" : "in";
    const [a = 0, b = 0] = anchor[across] ?? [];
    const long = Math.hypot(...now);
    const turned = !alone && isSmooth(anchor) && long;
    const k = turned ? -Math.hypot(a, b) / long : 0;
    return trim({
      ...anchor,
      [grip]: now,
      ...(turned && { [across]: pair(now[0] * k, now[1] * k) }),
    });
  });
}

/** Without a point; without the piece when one point is left of it. Nothing is left of the path then. */
export function without(all: readonly Piece[], [piece, point]: Spot): Piece[] {
  return all
    .map((its, i) =>
      i === piece ? { ...its, points: its.points.filter((_, j) => j !== point) } : its,
    )
    .filter((its, i) => i !== piece || its.points.length > 1);
}

/** A corner becomes a curve that goes straight through, and such a curve a corner. */
export function rounded(all: readonly Piece[], spot: Spot): Piece[] {
  const anchor = anchorAt(all, spot);
  const its = all[spot[0]];
  if (!anchor || !its) return [...all];
  if (!none(anchor.in) || !none(anchor.out)) return changed(all, spot, ({ x, y }) => ({ x, y }));
  const beside = (by: number) => {
    const i = spot[1] + by;
    const n = its.points.length;
    return its.points[its.closed ? (i + n) % n : i] ?? anchor;
  };
  const [a, b] = [beside(-1), beside(1)];
  // along the line between those beside it
  const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const way = [(b.x - a.x) / long, (b.y - a.y) / long] as const;
  const handle = (to: Anchor, sign: number) => {
    const k = (sign * Math.hypot(to.x - anchor.x, to.y - anchor.y)) / 3;
    return pair(way[0] * k, way[1] * k);
  };
  return changed(all, spot, (p) => trim({ ...p, in: handle(a, -1), out: handle(b, 1) }));
}

/** A new point on the path where it is nearest to `p`, when that is within `far`: the path looks as
 * it did. Answers where the point is. */
export function pointed(
  all: readonly Piece[],
  p: Point,
  far: number,
): { pieces: Piece[]; spot: Spot } | undefined {
  let [least, found] = [far, undefined as { spot: Spot; t: number } | undefined];
  const STEPS = 32;
  for (const [i, { points, closed }] of all.entries())
    for (let j = 0; j < points.length - (closed ? 0 : 1); j++) {
      const two = [points[j], points[(j + 1) % points.length]] as Anchor[];
      const ring = flat(opsOf([{ points: two }]), STEPS)[0] ?? [];
      for (let k = 1; k < ring.length; k++) {
        const [a, b] = [ring[k - 1] as Point, ring[k] as Point];
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const long = dx * dx + dy * dy;
        const t = long ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
        const off = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
        if (off < least)
          [least, found] = [off, { spot: [i, j], t: (k - 1 + t) / (ring.length - 1) }];
      }
    }
  if (!found) return undefined;
  const { spot, t } = found;
  const its = all[spot[0]] as Piece;
  const a = its.points[spot[1]] as Anchor;
  const next = (spot[1] + 1) % its.points.length;
  const b = its.points[next] as Anchor;
  const mix = (m: Point, n: Point): Point => ({
    x: m.x + (n.x - m.x) * t,
    y: m.y + (n.y - m.y) * t,
  });
  const straight = none(a.out) && none(b.in);
  const points = [...its.points];
  let made: Anchor;
  if (straight) made = trim(mix(a, b));
  else {
    // the two halves of a curve, as de Casteljau cuts it
    const c = { x: a.x + (a.out?.[0] ?? 0), y: a.y + (a.out?.[1] ?? 0) };
    const d = { x: b.x + (b.in?.[0] ?? 0), y: b.y + (b.in?.[1] ?? 0) };
    const [ac, cd, db] = [mix(a, c), mix(c, d), mix(d, b)];
    const [l, r] = [mix(ac, cd), mix(cd, db)];
    const m = mix(l, r);
    points[spot[1]] = trim({ ...a, out: pair(ac.x - a.x, ac.y - a.y) });
    points[next] = trim({ ...b, in: pair(db.x - b.x, db.y - b.y) });
    made = trim({
      ...m,
      in: pair(l.x - m.x, l.y - m.y),
      out: pair(r.x - m.x, r.y - m.y),
    });
  }
  points.splice(spot[1] + 1, 0, made);
  return {
    pieces: all.map((piece, i) => (i === spot[0] ? { ...piece, points } : piece)),
    spot: [spot[0], spot[1] + 1],
  };
}
