// Shapes of the tables as objects of a drawing, for as long as somebody works on them: selecting,
// dragging and the steps of a change are then the same as in a drawing. What a step made of an object
// is a shape again.

import {
  dotAt,
  FINE,
  type Looks,
  part,
  type Ring,
  type Shape,
  seenAs,
  unit,
} from "@statewalker/geo.shape-tiles";
import { Wrong } from "../model/edits.js";
import { kindOf } from "../model/kinds.js";
import { spots } from "../model/knife.js";
import { at, type Matrix, type Point } from "../model/matrix.js";
import { flat } from "../model/outline.js";
import { cleaned } from "../model/parts.js";
import type { Node, Style } from "../model/scene.js";

/** What an object of the tables was: by its `props`, which a copy of it shares. */
export interface Origin {
  id: number;
  shape: Shape;
  looks: Looks;
}
const origins = new WeakMap<object, Origin>();
export const originOf = (node: Node | undefined): Origin | undefined =>
  node && origins.get(node.props);

export interface As {
  /** Pixels in a unit, where widths are to be seen as they are; 1 where they are told. */
  zoom?: number;
  /** How large a point is, in units. */
  dot?: number;
}
export function nodeOf(from: Origin, { zoom = 1, dot = dotAt(zoom) / zoom }: As = {}): Node {
  const { id, shape, looks } = from;
  const { fill, stroke, width = 1, opacity, name } = seenAs(shape, looks);
  const style: Style = {
    ...(fill && shape.form !== "line" && { fill }),
    ...(stroke && { stroke, width: width / zoom }),
    ...(opacity !== undefined && { opacity }),
  };
  const common = {
    id: String(id),
    parent: null,
    // above all with a lower number
    order: `a${String(id).padStart(12, "0")}V`,
    style,
    ...(name && { name }),
  };
  if (shape.form === "point") {
    const [x = 0, y = 0] = shape.rings[0]?.at ?? [];
    const props = { w: dot, h: dot };
    spots.add(props);
    origins.set(props, from);
    return {
      ...common,
      kind: "ellipse",
      m: [1, 0, 0, 1, unit(x) - dot / 2, unit(y) - dot / 2],
      props,
    };
  }
  const pieces = shape.rings.map(({ at }) => {
    const points: Point[] = [];
    for (let i = 0; i < at.length; i += 2)
      points.push({ x: unit(at[i] as number), y: unit(at[i + 1] as number) });
    return { points, ...(shape.form === "area" && { closed: true }) };
  });
  const props = { pieces };
  origins.set(props, from);
  return { ...common, kind: "path", m: [1, 0, 0, 1, 0, 0], props };
}

/** The same shape where `m` puts it. */
const carried = (rings: readonly Ring[], m: Matrix): Ring[] =>
  rings.map(({ at: places, hole }) => {
    const out: number[] = [];
    for (let i = 0; i < places.length; i += 2) {
      const p = at(m, unit(places[i] as number), unit(places[i + 1] as number));
      out.push(part(p.x), part(p.y));
    }
    return { at: out, ...(hole && { hole }) };
  });

const MAKES = ["path", "rectangle", "ellipse"];
/** What a file of shapes can't hold is refused before it is tried. */
export function refuse(reason: string): never {
  throw new Wrong("bad-step", { reason });
}

/** What `node` is now; `was`: what it was before. */
export function shapeOf(node: Node, was?: Shape): Shape {
  if (was?.form === "point") {
    const { w, h } = node.props;
    const middle = at(node.m, w / 2, h / 2);
    return { form: "point", rings: [{ at: [part(middle.x), part(middle.y)] }] };
  }
  const same = originOf(node)?.shape;
  if (same) return { form: same.form, rings: carried(same.rings, node.m) };
  if (!MAKES.includes(node.kind))
    return refuse(`a GeoJSON file holds areas, lines and points, and no ${node.kind}`);
  const { ops } = kindOf(node).draw(node, undefined as never);
  const lines = flat(ops, 24).map((ring) => ring.map((p) => at(node.m, p.x, p.y)));
  const open = node.kind === "path" && !node.props.pieces.some((p: { closed?: true }) => p.closed);
  const packed = (points: readonly Point[]) => points.flatMap((p) => [part(p.x), part(p.y)]);
  if (open) {
    const rings = lines.filter((l) => l.length > 1).map((l) => ({ at: packed(l) }));
    return rings.length ? { form: "line", rings } : refuse("a line has two points at least");
  }
  const rings = cleaned(lines, FINE).flatMap((area) =>
    area.map((ring, i) => ({ at: packed(ring), ...(i > 0 && { hole: true }) })),
  );
  return rings.length ? { form: "area", rings } : refuse("it would leave an area of no size");
}

/** What of its looks the file is told: what they were made of alone is not. */
export function looksOf({ style = {}, name }: Node, shape: Shape, was: Looks): Looks {
  const plain = seenAs(shape, {});
  const told = (key: "fill" | "stroke" | "width" | "opacity") =>
    was[key] !== undefined || style[key] !== plain[key] ? style[key] : undefined;
  const out: Looks = {};
  for (const key of ["fill", "stroke", "width", "opacity"] as const) {
    const value = told(key);
    if (value !== undefined) Object.assign(out, { [key]: value });
  }
  return { ...out, ...(name && { name }) };
}
