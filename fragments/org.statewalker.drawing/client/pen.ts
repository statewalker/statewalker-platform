// The pen: a path point by point. A press sets a point, and a pull from it bends the curve there; a
// press on the first point closes the path, one on the last ends it. Places are those of the drawing.

import { moved, type Point } from "../src/model/matrix.js";

import type { Anchor, Piece } from "../src/model/outline.js";

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** `p`, or the place nearest to it that is right across, down or aslant from `from`. */
export function straightened(from: Point, p: Point): Point {
  const eighth = Math.PI / 4;
  const turn = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / eighth) * eighth;
  const long = (p.x - from.x) * Math.cos(turn) + (p.y - from.y) * Math.sin(turn);
  return { x: from.x + Math.cos(turn) * long, y: from.y + Math.sin(turn) * long };
}

export class Pen {
  points: Anchor[] = [];
  closed = false;
  /** Where the next point would be. */
  next: Point | undefined;

  /** `near`: how close to a point is on it. Whether the path is done. */
  down(p: Point, near: number): boolean {
    const [first, last] = [this.points[0], this.points.at(-1)];
    this.next = undefined;
    if (first && last && this.points.length > 1) {
      if (far(last, p) <= near) return true;
      if (far(first, p) <= near) {
        this.closed = true;
        return true;
      }
    } else if (last && far(last, p) <= near) return false;
    this.points.push({ x: p.x, y: p.y });
    return false;
  }
  /** The point that was set last is pulled to `p`. */
  pull(p: Point): void {
    const last = this.points.at(-1);
    if (!last) return;
    const [x, y] = [p.x - last.x, p.y - last.y];
    this.points[this.points.length - 1] = { x: last.x, y: last.y, in: [-x, -y], out: [x, y] };
  }
  /** Without the point that was set last. Whether any is left. */
  back(): boolean {
    this.points.pop();
    return this.points.length > 0;
  }

  /** It with the point that would be next. */
  get pieces(): Piece[] {
    const points = this.next ? [...this.points, this.next] : this.points;
    return [{ points, ...(this.closed && { closed: true }) }];
  }
  /** What is made of it: its points are counted from the first. Nothing of less than two. */
  get made() {
    const first = this.points[0];
    if (!first || this.points.length < 2) return undefined;
    const short = (v: number) => Number(v.toPrecision(10)) + 0;
    const pair = (v: readonly number[]) => v.map(short);
    const points = this.points.map((p) => ({
      x: short(p.x - first.x),
      y: short(p.y - first.y),
      ...(p.in && { in: pair(p.in) }),
      ...(p.out && { out: pair(p.out) }),
    }));
    return {
      m: moved(short(first.x), short(first.y)),
      props: { pieces: [{ points, ...(this.closed && { closed: true }) }] },
    };
  }
}
