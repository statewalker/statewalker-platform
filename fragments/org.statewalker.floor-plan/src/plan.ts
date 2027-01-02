// Walls and doors: where they stand after a change, what they look like in a drawing, and the
// bodies that they are in three dimensions. A wall's place is its `m` and its two ends, a door's is
// that of its middle.

import type { Completed, DrawingObject, DrawnPart } from "@statewalker/fragment.drawing/api";
import { DOOR, type DoorProps, HIGH, TALL, THICK, WALL, type WallProps, WIDE } from "./api.js";

type Matrix = DrawingObject["m"];
interface Point {
  x: number;
  y: number;
}
const through = ([a, b, c, d, e, f]: Matrix, { x, y }: Point): Point => ({
  x: a * x + c * y + e,
  y: b * x + d * y + f,
});
const after = (m: Matrix, n: Matrix): Matrix => {
  const [a, b, c, d] = m;
  const { x, y } = through(m, { x: n[4], y: n[5] });
  return [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], x, y];
};
const short = (n: number) => Number(n.toFixed(3)) + 0;
const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A door is put on a wall that is no farther than this. */
const REACH = 100;

interface Wall {
  id: string;
  parent: string | null;
  from: Point;
  to: Point;
  long: number;
  thick: number;
  high: number;
  props: WallProps;
}
function wallOf({ id, parent, m, props }: DrawingObject): Wall {
  const its = props as WallProps;
  const [from, to] = [through(m, its.from), through(m, its.to)];
  const { thick = THICK, high = HIGH } = its;
  return { id, parent, from, to, long: far(from, to), thick, high, props: its };
}
/** The place on the wall's line that is the nearest to `p`, by how far it is from the start. */
function along({ from, to, long }: Wall, p: Point): number {
  if (!long) return 0;
  const t = ((p.x - from.x) * (to.x - from.x) + (p.y - from.y) * (to.y - from.y)) / long;
  return Math.max(0, Math.min(long, t));
}
const placeAt = ({ from, to, long }: Wall, at: number): Point => {
  const t = long ? at / long : 0;
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
};

interface Door {
  id: string;
  parent: string | null;
  m: Matrix;
  w: number;
  high: number;
  wall?: Wall;
  at: number;
  props: DoorProps;
}

/** How far the door's middle can be from the start of its wall, so that all of it is in. */
const held = (wall: Wall, at: number, w: number) =>
  wall.long <= w ? wall.long / 2 : Math.max(w / 2, Math.min(wall.long - w / 2, at));

function doorOf(object: DrawingObject, walls: readonly Wall[], changed: boolean): Door {
  const { id, parent, m } = object;
  const props = object.props as DoorProps;
  const [a, b, c, d, x, y] = m;
  const w = short((props.w ?? WIDE) * (Math.hypot(a, b) || 1));
  const own = walls.filter((wall) => wall.parent === parent && wall.long > 0);
  let wall = changed ? undefined : own.find((one) => one.id === props.wall);
  let at = props.at ?? 0;
  if (!wall && (changed || props.wall !== undefined)) {
    const near = own
      .map((one) => ({ one, gone: far(placeAt(one, along(one, { x, y })), { x, y }) }))
      .filter(({ gone }) => gone <= REACH)
      .sort((p, q) => p.gone - q.gone)[0];
    wall = near?.one;
    if (wall) at = along(wall, { x, y });
  }
  const high = props.high ?? TALL;
  if (!wall) return { id, parent, m, w, high, at, props };
  at = short(held(wall, at, w));
  // it opens to the side that it opened to
  let [dx, dy] = [(wall.to.x - wall.from.x) / wall.long, (wall.to.y - wall.from.y) / wall.long];
  if (a * dx + b * dy < 0) [dx, dy] = [-dx, -dy];
  const side = a * d - b * c < 0 ? -1 : 1;
  const middle = placeAt(wall, at);
  const turned = [dx, dy, -dy * side, dx * side].map((n) => Number(n.toFixed(9)) + 0);
  const now = [...turned, short(middle.x), short(middle.y)] as unknown as Matrix;
  return { id, parent, m: now, w, high, wall, at, props };
}

/** An end of a wall that was put near another wall is on it. */
function joined(wall: Wall, walls: readonly Wall[]): Wall {
  const others = walls.filter((one) => one.id !== wall.id && one.parent === wall.parent);
  const end = (p: Point): Point => {
    for (const { from, to, thick } of others)
      for (const corner of [from, to]) if (far(corner, p) <= thick) return corner;
    for (const one of others) {
      const on = placeAt(one, along(one, p));
      if (far(on, p) <= one.thick) return on;
    }
    return p;
  };
  const [from, to] = [end(wall.from), end(wall.to)];
  const long = far(from, to);
  return long > wall.thick ? { ...wall, from, to, long } : wall;
}

/** Where no door is, from the wall's start to its end. */
function between(wall: Wall, doors: readonly Door[]): [from: number, to: number][] {
  const gaps = doors
    .filter((door) => door.wall?.id === wall.id)
    .map(({ at, w }) => [at - w / 2, at + w / 2] as const)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  // two walls that meet fill their corner
  let now = -wall.thick / 2;
  for (const [from, to] of gaps) {
    if (from > now) out.push([now, from]);
    now = Math.max(now, to);
  }
  if (now < wall.long) out.push([now, wall.long + wall.thick / 2]);
  return out;
}

const INK = "#374151";
/** In the coordinates of the wall, whose start is 0. */
function drawnWall(wall: Wall, doors: readonly Door[]): DrawnPart[] {
  const [dx, dy] = wall.long
    ? [(wall.to.x - wall.from.x) / wall.long, (wall.to.y - wall.from.y) / wall.long]
    : [1, 0];
  const half = wall.thick / 2;
  const at = (x: number, y: number) => ({
    x: short(dx * x - dy * y),
    y: short(dy * x + dx * y),
  });
  const pieces = between(wall, doors).map(([from, to]) => ({
    closed: true,
    points: [at(from, -half), at(to, -half), at(to, half), at(from, half)],
  }));
  return pieces.length ? [{ kind: "path", style: { fill: INK }, props: { pieces } }] : [];
}
/** How far the handles of a quarter of a circle are, for a radius of 1. */
const ROUND = 0.5522847498;
function drawnDoor({ w, wall }: Door): DrawnPart[] {
  const thick = wall?.thick ?? THICK;
  const line = { stroke: INK, width: 2 };
  const y = thick / 2;
  const k = short(w * ROUND);
  return [
    // the opening, by which it is taken
    {
      kind: "rectangle",
      m: [1, 0, 0, 1, -w / 2, -y],
      style: { fill: "#ffffff" },
      props: { w, h: thick },
    },
    {
      kind: "path",
      style: line,
      props: {
        pieces: [
          {
            points: [
              { x: -w / 2, y },
              { x: -w / 2, y: y + w, out: [k, 0] },
              { x: w / 2, y, in: [0, k] },
            ],
          },
        ],
      },
    },
  ];
}

interface Plan {
  walls: Wall[];
  doors: Door[];
}
function planOf(objects: readonly DrawingObject[], changed: ReadonlySet<string>): Plan {
  const all = objects.filter((o) => o.kind === WALL).map(wallOf);
  // of two that changed, the later one joins the other
  const still = all.filter((wall) => !changed.has(wall.id));
  const now = new Map(still.map((wall) => [wall.id, wall]));
  for (const wall of all) if (!now.has(wall.id)) now.set(wall.id, joined(wall, [...now.values()]));
  const walls = all.map(({ id }) => now.get(id) as Wall);
  const doors = objects
    .filter((o) => o.kind === DOOR)
    .map((o) => doorOf(o, walls, changed.has(o.id)));
  return { walls, doors };
}

/** What a change left of walls and doors, set right, and what they look like. */
export function complete(
  objects: readonly DrawingObject[],
  changed: ReadonlySet<string>,
): Completed[] {
  const { walls, doors } = planOf(objects, changed);
  return [
    ...walls.map((wall): Completed => {
      const { from, to, props } = wall;
      const [x, y] = [short(from.x), short(from.y)];
      return {
        id: wall.id,
        m: [1, 0, 0, 1, x, y],
        props: {
          ...props,
          from: { x: 0, y: 0 },
          to: { x: short(to.x - x), y: short(to.y - y) },
        },
        drawn: drawnWall(wall, doors),
      };
    }),
    ...doors.map((door): Completed => {
      const { id, m, w, wall, at, props } = door;
      const { wall: _, at: __, ...own } = props;
      return {
        id,
        m,
        props: { ...own, w, ...(wall && { wall: wall.id, at }) },
        drawn: drawnDoor(door),
      };
    }),
  ];
}

// ---- in three dimensions -------------------------------------------------------------------------

/** A body that stands on the floor or over a door, or a floor: a box `w` long, `d` deep and `h`
 * high, turned by `angle` around its middle. Lengths are in centimeters, `y` goes up. */
export interface Solid {
  id: string;
  kind: "wall" | "door" | "floor";
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  angle: number;
  color?: string;
}
/** The most bodies that a page is given. */
const MOST = 1500;

/** What lies on the floor: one that is over another is a little higher, so that both are seen. */
function floorsOf(objects: readonly DrawingObject[]): Solid[] {
  const out: (Solid & { around: [x: number, y: number, w: number, h: number] })[] = [];
  for (const o of objects) {
    if (!isFloor(o)) continue;
    const { w, h } = o.props as { w: number; h: number };
    const [a, b, c, d] = o.m;
    const middle = through(o.m, { x: w / 2, y: h / 2 });
    const wide = Math.abs(a * w) + Math.abs(c * h);
    const high = Math.abs(b * w) + Math.abs(d * h);
    const around: [number, number, number, number] = [middle.x, middle.y, wide, high];
    const under = out.filter(
      ({ around: [x, y, w, h] }) =>
        Math.abs(x - middle.x) * 2 < w + wide && Math.abs(y - middle.y) * 2 < h + high,
    );
    out.push({
      ...{ id: o.id, kind: "floor", x: middle.x, z: middle.y },
      y: under.reduce((top, { y }) => Math.max(top, y + 1), 0),
      ...{ w: w * Math.hypot(a, b), h: 1, d: h * Math.hypot(c, d) },
      angle: -Math.atan2(b, a),
      color: o.style?.fill,
      around,
    });
  }
  return out.map(({ around: _, ...floor }) => floor);
}
const isFloor = ({ kind, style }: DrawingObject) =>
  kind === "rectangle" && !!style?.fill && style.fill !== "none";

/** What a plan is in three dimensions, and how much of it is not. */
export interface Modelled {
  solids: Solid[];
  /** Doors that stand in no wall. */
  doors: number;
  /** Shapes that are neither walls, doors nor floors. */
  shapes: number;
}

/** The bodies of a drawing's walls, doors and coloured rectangles, which are floors. */
export function modelOf(objects: readonly DrawingObject[]): Modelled {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const seen: DrawingObject[] = [];
  for (const o of objects) {
    let m = o.m;
    let hidden = !!o.hidden;
    const way = new Set([o.id]);
    for (let p = o.parent; p && !way.has(p); p = byId.get(p)?.parent ?? null) {
      way.add(p);
      const holder = byId.get(p);
      if (!holder) break;
      m = after(holder.m, m);
      hidden ||= !!holder.hidden;
    }
    // all in the drawing itself: a door and its wall are still together
    if (!hidden) seen.push({ ...o, m, parent: null });
  }
  const { walls, doors } = planOf(seen, new Set());
  const out = floorsOf(seen);
  const turned = ({ from, to }: Wall) => -Math.atan2(to.y - from.y, to.x - from.x);
  for (const wall of walls) {
    const body = (from: number, to: number, low: number, high: number): Solid => {
      const t = wall.long ? (from + to) / 2 / wall.long : 0;
      return {
        ...{ id: wall.id, kind: "wall" },
        x: wall.from.x + (wall.to.x - wall.from.x) * t,
        y: (low + high) / 2,
        z: wall.from.y + (wall.to.y - wall.from.y) * t,
        ...{ w: to - from, h: high - low, d: wall.thick, angle: turned(wall) },
      };
    };
    for (const [from, to] of between(wall, doors)) out.push(body(from, to, 0, wall.high));
    for (const { at, w, high, wall: its } of doors)
      if (its?.id === wall.id && high < wall.high)
        out.push(body(at - w / 2, at + w / 2, high, wall.high));
  }
  for (const { id, m, w, high, wall } of doors) {
    if (!wall) continue;
    // it stands open, as it is drawn
    const thick = wall.thick / 2;
    const middle = through(m, { x: -w / 2, y: thick + w / 2 });
    out.push({
      ...{ id, kind: "door", x: middle.x, y: high / 2, z: middle.y },
      ...{ w, h: high, d: 4, angle: -Math.atan2(m[3], m[2]) },
    });
  }
  const rounded = ({ x, y, z, w, h, d, angle, ...more }: Solid): Solid => ({
    ...more,
    ...{ x: short(x), y: short(y), z: short(z), w: short(w), h: short(h), d: short(d) },
    angle: short(angle),
  });
  const other = (o: DrawingObject) =>
    ![WALL, DOOR, "group", "layer"].includes(o.kind) && !isFloor(o);
  return {
    solids: out
      .filter((s) => s.w > 0 && s.h > 0 && s.d > 0)
      .slice(0, MOST)
      .map(rounded),
    doors: doors.filter((door) => !door.wall).length,
    shapes: seen.filter(other).length,
  };
}
