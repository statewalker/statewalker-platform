// The steps that a person, a script or an agent changes a drawing with, run on its scene.

import { type Schema, validate } from "@statewalker/core.sdk/schema";
import { MAX_OBJECT, type Step } from "../api.js";
import { boundsOf, endsOf, KINDS, kindOf, ownBox } from "./kinds.js";
import { isArea, knifeOf, leftOf } from "./knife.js";
import {
  around,
  type Box,
  inverse,
  joined,
  type Matrix,
  moved,
  SAME,
  scaled,
  skewed,
  times,
  turned,
} from "./matrix.js";
import { type Node, newId, type Scene, type Style } from "./scene.js";

/** A step that can't be made, as the command's own error says it. */
export class Wrong extends Error {
  constructor(
    readonly code: "no-object" | "bad-step" | "too-many",
    readonly data: { id: string } | { reason: string } | { max: number },
  ) {
    super(code);
  }
}
const wrong = (reason: string) => new Wrong("bad-step", { reason });

const DEGREE = Math.PI / 180;

const nodeOf = (scene: Scene, id: string): Node => {
  const node = scene.get(id);
  if (!node) throw new Wrong("no-object", { id });
  return node;
};
/** The objects named, but none that is in another of them. Locked ones are refused. */
function chosen(scene: Scene, ids: readonly string[]): Node[] {
  const all = new Set(ids);
  return [...all]
    .map((id) => nodeOf(scene, id))
    .filter((node) => {
      if (scene.is("locked", node)) throw wrong(`"${node.id}" is locked`);
      for (const n of scene.chain(scene.get(node.parent))) if (all.has(n.id)) return false;
      return true;
    });
}
/** The same from the bottom to the top. */
function drawn(scene: Scene, ids: readonly string[]): Node[] {
  const all = new Set(chosen(scene, ids));
  return [...scene.under(null)].filter((node) => all.has(node));
}
/** The holder a step names. */
function holder(scene: Scene, id: string | null): Node | undefined {
  if (id === null) return undefined;
  const node = nodeOf(scene, id);
  if (!kindOf(node).holds) throw wrong(`"${id}" is no group and no layer`);
  if (scene.is("locked", node)) throw wrong(`"${id}" is locked`);
  return node;
}
/** The matrix that puts `node` at `world` when it is in `parent`. */
const within = (scene: Scene, parent: string | null, world: Matrix): Matrix =>
  times(inverse(scene.world(scene.get(parent))), world);
const carry = (scene: Scene, node: Node, by: Matrix) =>
  scene.patch(node.id, {
    m: sound(within(scene, node.parent, times(by, scene.world(node)))),
  });
/** An object of no size can't be given one again. */
function sound(m: Matrix): Matrix {
  const size = Math.abs(m[0] * m[3] - m[1] * m[2]);
  if (!m.every(Number.isFinite) || !(size > 1e-12))
    throw wrong("it would leave an object of no size");
  return m;
}
const boundsOfAll = (scene: Scene, nodes: readonly Node[]): Box | undefined => {
  const boxes = nodes.map((n) => boundsOf(n, scene)).filter((b) => b !== undefined);
  return boxes.length ? joined(boxes) : undefined;
};

/** `props` as its kind takes them. */
function checked(scene: Scene, kind: string, props: unknown): void {
  const its = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined;
  if (!its && !scene.others.has(kind))
    throw wrong(`no kind "${kind}": ${[...Object.keys(KINDS), ...scene.others].join(", ")}`);
  // the runtime half has checked those of another fragment (src/others.ts)
  const [problem] = its ? validate(its.props as Schema, props) : [];
  if (problem) throw wrong(`${kind} props: ${problem.message}`);
  if (JSON.stringify(props).length > MAX_OBJECT) throw wrong("the object is too long");
}

/** Without what says nothing: no name, no dashes, not hidden. */
const styled = (was: Style | undefined, more: Style): Style => {
  const { dash, ...style } = { ...was, ...more };
  return { ...style, ...(dash?.length ? { dash } : {}) };
};

function copy(
  scene: Scene,
  node: Node,
  parent: string | null,
  m: Matrix,
  ids: Map<string, string>,
) {
  const id = newId();
  ids.set(node.id, id);
  scene.put({ ...node, id, parent, m, order: scene.above(parent) });
  for (const child of scene.children(node.id)) copy(scene, child, id, child.m, ids);
  return id;
}
/** The ends of arrow `node`, each passed through `end`. */
type Ends = { from: { node?: string }; to: { node?: string } };
function withEnds(scene: Scene, node: Node, end: (its: Ends["from"], at: "from" | "to") => object) {
  const { from, to } = node.props as Ends;
  scene.patch(node.id, { props: { ...node.props, from: end(from, "from"), to: end(to, "to") } });
}

/** Where a text is put when it changes: one that is as wide as its words keeps its middle, or its
 * right side, when it is aligned to that. */
function anchored(was: Node, now: Node): Matrix {
  const by = ({ center: 0.5, right: 1 } as Record<string, number>)[now.props.align];
  const free = (node: Node) => node.kind === "text" && node.props.w === undefined;
  if (!by || !free(was) || !free(now) || was.props.align !== now.props.align) return now.m;
  const wide = (node: Node) => KINDS.text?.box?.(node).w ?? 0;
  return times(now.m, moved((wide(was) - wide(now)) * by, 0));
}

type Run<D extends Step["do"]> = (scene: Scene, step: Extract<Step, { do: D }>) => string[];
const RUNS: { [D in Step["do"]]: Run<D> } = {
  create(scene, { id = newId(), kind, x = 0, y = 0, m, parent = null, name, style, props = {} }) {
    if (scene.get(id)) throw wrong(`"${id}" is there already`);
    checked(scene, kind, props);
    holder(scene, parent);
    for (const followed of kindOf({ kind, props } as Node).follows?.({ props } as Node) ?? [])
      nodeOf(scene, followed);
    scene.put({
      id,
      kind,
      parent,
      order: scene.above(parent),
      m: sound(times(moved(x, y), m ?? SAME)),
      ...(name && { name }),
      ...(style && { style: styled(undefined, style) }),
      props,
    });
    return [id];
  },
  remove(scene, { ids }) {
    const nodes = chosen(scene, ids);
    const gone = new Set<string>();
    for (const node of nodes) {
      gone.add(node.id);
      for (const n of scene.under(node.id)) gone.add(n.id);
    }
    // an arrow that followed one of them ends where it ended
    for (const node of [...scene.nodes.values()]) {
      if (
        gone.has(node.id) ||
        !kindOf(node)
          .follows?.(node)
          .some((id) => gone.has(id))
      )
        continue;
      const ends = endsOf(node, scene);
      withEnds(scene, node, (end, at) =>
        end.node && gone.has(end.node) ? { x: ends[at].x, y: ends[at].y } : end,
      );
    }
    for (const node of nodes) scene.remove(node.id);
    return [];
  },
  transform(scene, { ids, move, turn, scale, skew, about, matrix }) {
    const nodes = chosen(scene, ids);
    const box = boundsOfAll(scene, nodes);
    const [x, y] = about ?? (box ? [box.x + box.w / 2, box.y + box.h / 2] : [0, 0]);
    let m: Matrix = matrix ?? SAME;
    const then = (next: Matrix) => {
      m = times(around(x as number, y as number, next), m);
    };
    if (scale) then(scaled(scale[0] as number, scale[1]));
    if (skew) then(skewed((skew[0] as number) * DEGREE, (skew[1] as number) * DEGREE));
    if (turn) then(turned(turn * DEGREE));
    if (move) m = times(moved(move[0] as number, move[1] as number), m);
    for (const node of nodes) carry(scene, node, m);
    return ids as string[];
  },
  fit(scene, { id, box }) {
    const [node] = chosen(scene, [id]) as [Node];
    const fit = kindOf(node).fit;
    if (fit) scene.patch(id, fit(node, box));
    else {
      const was = ownBox(node, scene);
      if (!was) return [id];
      const across = was.w ? box.w / was.w : 1;
      const down = was.h ? box.h / was.h : 1;
      const m = times(moved(box.x, box.y), times(scaled(across, down), moved(-was.x, -was.y)));
      scene.patch(id, { m: sound(times(node.m, m)) });
    }
    return [id];
  },
  style(scene, { ids, style }) {
    // a group has an opacity of its own; its colours are those of what is in it
    const { opacity, ...colours } = style;
    const on = (node: Node) => {
      if (kindOf(node).holds && Object.keys(colours).length)
        for (const child of scene.children(node.id)) on(child);
      else scene.patch(node.id, { style: styled(node.style, colours) });
    };
    for (const node of chosen(scene, ids)) {
      if (Object.keys(colours).length) on(node);
      if (opacity !== undefined)
        scene.patch(node.id, { style: styled(scene.get(node.id)?.style, { opacity }) });
    }
    return ids as string[];
  },
  set(scene, { ids, name, hidden, locked, props }) {
    for (const id of ids) {
      const { name: was, hidden: unseen, locked: kept, ...node } = nodeOf(scene, id);
      const next = { ...node, ...(props && { props: { ...node.props, ...props } }) };
      if (props) {
        if (scene.is("locked", scene.get(id))) throw wrong(`"${id}" is locked`);
        checked(scene, node.kind, next.props);
        next.m = anchored(node as Node, next as Node);
      }
      const [called, hide, lock] = [
        name === undefined ? was : name,
        hidden ?? unseen,
        locked ?? kept,
      ];
      scene.put({
        ...next,
        ...(called && { name: called }),
        ...(hide && { hidden: true }),
        ...(lock && { locked: true }),
      });
    }
    return ids as string[];
  },
  group(scene, { ids, id = newId(), name }) {
    if (scene.get(id)) throw wrong(`"${id}" is there already`);
    const nodes = drawn(scene, ids);
    const top = nodes.at(-1) as Node;
    const { parent } = top;
    if (nodes.some((n) => n.kind === "layer")) throw wrong("a layer goes into no group");
    const order = scene.above(parent, top.id);
    scene.put({ id, kind: "group", parent, order, m: SAME, ...(name && { name }), props: {} });
    for (const node of nodes)
      scene.patch(node.id, {
        m: within(scene, id, scene.world(node)),
        order: scene.above(id),
        parent: id,
      });
    return [id];
  },
  ungroup(scene, { ids }) {
    return chosen(scene, ids).flatMap((group) => {
      if (!kindOf(group).holds) throw wrong(`"${group.id}" is no group`);
      let below = group.id;
      const out = [...scene.children(group.id)].map((child) => {
        const order = scene.above(group.parent, below);
        const opacity = (group.style?.opacity ?? 1) * (child.style?.opacity ?? 1);
        scene.patch(child.id, {
          parent: group.parent,
          order,
          m: times(group.m, child.m),
          ...(opacity !== (child.style?.opacity ?? 1) && { style: { ...child.style, opacity } }),
        });
        below = child.id;
        return child.id;
      });
      scene.remove(group.id);
      return out;
    });
  },
  duplicate(scene, { ids, by: [x = 16, y = 16] = [] }) {
    const copies = new Map<string, string>();
    const made = drawn(scene, ids).map((node) => {
      const m = within(scene, node.parent, times(moved(x, y), scene.world(node)));
      return copy(scene, node, node.parent, m, copies);
    });
    // an arrow between two that are copied goes between the copies
    for (const id of copies.values()) {
      const node = scene.get(id) as Node;
      if (
        kindOf(node)
          .follows?.(node)
          .some((followed) => copies.has(followed))
      )
        withEnds(scene, node, (end) => ({
          ...end,
          ...(end.node && { node: copies.get(end.node) ?? end.node }),
        }));
    }
    return made;
  },
  order(scene, { ids, to }) {
    const nodes = drawn(scene, ids);
    // several keep their order among themselves
    if (to === "back" || to === "up") nodes.reverse();
    const own = new Set(nodes.map((n) => n.id));
    for (const node of nodes) {
      const beside = scene.children(node.parent);
      const i = beside.findIndex((n) => n.id === node.id);
      const next = beside[to === "up" ? i + 1 : i - 1];
      if (to === "front") scene.patch(node.id, { order: scene.above(node.parent) });
      else if (to === "back")
        scene.patch(node.id, { order: scene.beneath(node.parent, beside[0]?.id as string) });
      else if (next && !own.has(next.id))
        scene.patch(node.id, {
          order: scene[to === "up" ? "above" : "beneath"](node.parent, next.id),
        });
    }
    return ids as string[];
  },
  into(scene, { id, parent, above }) {
    const [node] = chosen(scene, [id]) as [Node];
    const target = holder(scene, parent);
    for (const n of scene.chain(target)) if (n.id === id) throw wrong(`"${id}" can't be in itself`);
    const beside = scene.children(parent).filter((n) => n.id !== id);
    if (above !== undefined && !beside.some((n) => n.id === above))
      throw wrong(`"${above}" is not in that parent`);
    const bottom = beside[0];
    scene.patch(id, {
      m: within(scene, parent, scene.world(node)),
      order:
        above !== undefined
          ? scene.above(parent, above)
          : bottom
            ? scene.beneath(parent, bottom.id)
            : scene.above(parent),
      parent,
    });
    return [id];
  },
  cut(scene, { by, ids, keep }) {
    const [tool] = chosen(scene, [by]) as [Node];
    const knife = knifeOf(scene, tool);
    if (!knife) throw wrong(`"${by}" has no area to cut with`);
    const under = ids
      ? chosen(scene, ids)
      : [...scene.under(null)].filter((node) => open(scene, node));
    const out: string[] = [];
    for (const node of under) {
      if (node.id === by || !isArea(node)) continue;
      const left = leftOf(scene, node, knife);
      if (left === "same") continue;
      if (left) {
        scene.put(left);
        out.push(node.id);
      } else RUNS.remove(scene, { do: "remove", ids: [node.id] });
    }
    if (!keep) RUNS.remove(scene, { do: "remove", ids: [by] });
    return out;
  },
  align(scene, { ids, to }) {
    const nodes = chosen(scene, ids);
    const all = boundsOfAll(scene, nodes);
    if (!all) return ids as string[];
    for (const node of nodes) {
      const box = boundsOf(node, scene);
      if (!box) continue;
      const [right, down] = [all.x + all.w - box.x - box.w, all.y + all.h - box.y - box.h];
      const by = {
        left: [all.x - box.x, 0],
        center: [(all.x - box.x + right) / 2, 0],
        right: [right, 0],
        top: [0, all.y - box.y],
        middle: [0, (all.y - box.y + down) / 2],
        bottom: [0, down],
      }[to] as [number, number];
      carry(scene, node, moved(...by));
    }
    return ids as string[];
  },
};

/** What is cut when nothing is named: all that is seen and may be changed. */
const open = (scene: Scene, node: Node) => !scene.is("hidden", node) && !scene.is("locked", node);

/** Runs a step; answers what it made or changed. */
export const runStep = (scene: Scene, step: Step): string[] =>
  (RUNS[step.do] as (scene: Scene, step: Step) => string[])(scene, step);
