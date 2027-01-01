// The `d` of an SVG path as points with the handles of their curves, as a drawing has them
// (org.statewalker.drawing's kind `path`), and back.

import { written } from "./matrix.js";

export interface Anchor {
  x: number;
  y: number;
  /** The handles of its curves, from itself. */
  in?: number[];
  out?: number[];
}
export interface Piece {
  closed?: boolean;
  points: Anchor[];
}

const COUNT: Record<string, number> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};
const NUMBER = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy;
/** The flags of an arc may be written without anything between them. */
const FLAG = /[\s,]*([01])/y;

/** The curves of an arc from one place to another, each with its two handles and its end. */
function arc(
  [x1, y1]: readonly [number, number],
  [rx0, ry0, turn, large, sweep, x2, y2]: readonly number[],
): number[][] {
  let [rx, ry] = [Math.abs(rx0 as number), Math.abs(ry0 as number)];
  const [ex, ey] = [x2 as number, y2 as number];
  if (!rx || !ry || (x1 === ex && y1 === ey)) return [[x1, y1, ex, ey, ex, ey]];
  const phi = ((turn as number) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(phi), Math.sin(phi)];
  const [dx, dy] = [(x1 - ex) / 2, (y1 - ey) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const over = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (over > 1) {
    rx *= Math.sqrt(over);
    ry *= Math.sqrt(over);
  }
  const under = rx * rx * py * py + ry * ry * px * px;
  const k =
    Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under)) * (large === sweep ? -1 : 1);
  const [qx, qy] = [(k * rx * py) / ry, (-k * ry * px) / rx];
  const [cx, cy] = [cos * qx - sin * qy + (x1 + ex) / 2, sin * qx + cos * qy + (y1 + ey) / 2];
  const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-9));
  const step = by / parts;
  const pull = (4 / 3) * Math.tan(step / 4);
  const at = (u: number, v: number) => [
    cx + cos * rx * u - sin * ry * v,
    cy + sin * rx * u + cos * ry * v,
  ];
  return Array.from({ length: parts }, (_, i) => {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    const end = i === parts - 1 ? [ex, ey] : at(Math.cos(b), Math.sin(b));
    return [
      ...at(Math.cos(a) - pull * Math.sin(a), Math.sin(a) + pull * Math.cos(a)),
      ...at(Math.cos(b) + pull * Math.sin(b), Math.sin(b) - pull * Math.cos(b)),
      ...end,
    ];
  });
}

/** As many digits as are seen of a handle worked out here. */
const fine = (n: number) => Number(n.toFixed(6)) + 0;

/** The pieces of `d`, up to where it can't be read, as every browser draws it. */
export function piecesOf(d: string): Piece[] {
  const out: Piece[] = [];
  let now: Piece | undefined;
  let [x, y] = [0, 0];
  /** The last handle, which a smooth curve goes on from, and the curve it was of. */
  let last: { x: number; y: number; of: string } | undefined;
  const begin = () => {
    if (now) return now;
    now = { points: [{ x, y }] };
    out.push(now);
    return now;
  };
  const line = (to: [number, number]) => {
    begin().points.push({ x: to[0], y: to[1] });
    [x, y] = to;
  };
  const curve = ([ax, ay, bx, by, ex, ey]: readonly number[]) => {
    const { points } = begin();
    const from = points.at(-1) as Anchor;
    const [ox, oy] = [fine((ax as number) - from.x), fine((ay as number) - from.y)];
    if (ox || oy) from.out = [ox, oy];
    const end: Anchor = { x: fine(ex as number), y: fine(ey as number) };
    const [ix, iy] = [fine((bx as number) - end.x), fine((by as number) - end.y)];
    if (ix || iy) end.in = [ix, iy];
    points.push(end);
    [x, y] = [ex as number, ey as number];
  };
  const close = () => {
    if (!now) return;
    const { points } = now;
    now.closed = true;
    const [first, end] = [points[0] as Anchor, points.at(-1) as Anchor];
    // the last place is the first one again
    if (points.length > 2 && Math.hypot(first.x - end.x, first.y - end.y) < 1e-6) {
      if (end.in) first.in = end.in;
      points.pop();
    }
    [x, y] = [first.x, first.y];
    now = undefined;
  };
  const commands = /[\s,]*([mlhvcsqtaz])/iy;
  let i = 0;
  let name = "";
  for (;;) {
    commands.lastIndex = i;
    const found = commands.exec(d)?.[1];
    if (found) {
      name = found;
      i = commands.lastIndex;
    } else if (!name || name.toLowerCase() === "z") break;
    // after the first place of a move there are lines
    else if (name === "m") name = "l";
    else if (name === "M") name = "L";
    const kind = name.toLowerCase();
    if (!out.length && !now && kind !== "m") break;
    if (kind === "z") {
      close();
      last = undefined;
      continue;
    }
    const v: number[] = [];
    while (v.length < (COUNT[kind] as number)) {
      const one = kind === "a" && (v.length === 3 || v.length === 4) ? FLAG : NUMBER;
      one.lastIndex = i;
      const n = one.exec(d)?.[1];
      if (n === undefined || !Number.isFinite(Number(n))) break;
      v.push(Number(n));
      i = one.lastIndex;
    }
    if (v.length < (COUNT[kind] as number)) break;
    const own = name === kind;
    const at = (j: number): [number, number] => [
      (v[j] as number) + (own ? x : 0),
      (v[j + 1] as number) + (own ? y : 0),
    ];
    const mirrored = (of: string): [number, number] =>
      last && of.includes(last.of) ? [2 * x - last.x, 2 * y - last.y] : [x, y];
    const handle = ([hx, hy]: readonly number[]) => {
      last = { x: hx as number, y: hy as number, of: kind };
    };
    const square = ([qx, qy]: [number, number], [ex, ey]: [number, number]) => {
      const third = (a: number, b: number) => a + ((b - a) * 2) / 3;
      curve([third(x, qx), third(y, qy), third(ex, qx), third(ey, qy), ex, ey]);
      handle([qx, qy]);
    };
    if (kind === "m") {
      now = undefined;
      [x, y] = at(0);
      begin();
      last = undefined;
    } else if (kind === "c" || kind === "s") {
      const first = kind === "c" ? at(0) : mirrored("cs");
      const second = at(kind === "c" ? 2 : 0);
      curve([...first, ...second, ...at(kind === "c" ? 4 : 2)]);
      handle(second);
    } else if (kind === "q") square(at(0), at(2));
    else if (kind === "t") square(mirrored("qt"), at(0));
    else {
      if (kind === "l") line(at(0));
      else if (kind === "h") line([(v[0] as number) + (own ? x : 0), y]);
      else if (kind === "v") line([x, (v[0] as number) + (own ? y : 0)]);
      else for (const one of arc([x, y], [...v.slice(0, 5), ...at(5)])) curve(one);
      last = undefined;
    }
  }
  return out.filter(({ points, closed }) => points.length > 1 || closed);
}

/** The `d` of `pieces`. */
export function pathOf(pieces: readonly Piece[]): string {
  const at = (...all: number[]) => all.map(written).join(" ");
  return pieces
    .map(({ points, closed }) => {
      const [first] = points;
      if (!first) return "";
      let d = `M${at(first.x, first.y)}`;
      for (let i = 1; i < points.length + (closed ? 1 : 0); i++) {
        const a = points[i - 1] as Anchor;
        const b = points[i % points.length] as Anchor;
        const [ax = 0, ay = 0] = a.out ?? [];
        const [bx = 0, by = 0] = b.in ?? [];
        if (a.out || b.in) d += `C${at(a.x + ax, a.y + ay, b.x + bx, b.y + by, b.x, b.y)}`;
        else if (i < points.length) d += `L${at(b.x, b.y)}`;
      }
      return d + (closed ? "Z" : "");
    })
    .join("");
}

/** The pieces of `points`: of a polyline, or a polygon. */
export function cornersIn(points: string, closed: boolean): Piece[] {
  const all = (points.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const wrong = all.findIndex((n) => !Number.isFinite(n));
  if (wrong >= 0) all.length = wrong;
  const out: Anchor[] = [];
  for (let i = 0; i + 1 < all.length; i += 2)
    out.push({ x: all[i] as number, y: all[i + 1] as number });
  return out.length > 1 ? [{ ...(closed && { closed }), points: out }] : [];
}
