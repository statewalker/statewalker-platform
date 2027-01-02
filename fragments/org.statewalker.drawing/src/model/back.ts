// Taking a change back, or making it again, when others may have changed the same objects since: what
// they changed stays, all else becomes as it was.

import type { Change, Node, Scene } from "./scene.js";

/** Whether both say the same, in whatever order their keys are. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const [x, y] = [a, b] as [Record<string, unknown>, Record<string, unknown>];
  const keys = Object.keys(x);
  return (
    Array.isArray(a) === Array.isArray(b) &&
    keys.length === Object.keys(y).length &&
    keys.every((key) => Object.hasOwn(y, key) && same(x[key], y[key]))
  );
}

/** `now` with what differs between `from` and `to` as in `to`, where `now` still is as `from`. */
function turnedBack<T extends object>(now: T, from: T, to: T): T {
  const out = { ...now } as Record<string, unknown>;
  const [n, f, t] = [now, from, to] as Record<string, unknown>[] as [
    Record<string, unknown>,
    Record<string, unknown>,
    Record<string, unknown>,
  ];
  for (const key of new Set([...Object.keys(f), ...Object.keys(t)])) {
    if (same(f[key], t[key]) || !same(n[key], f[key])) continue;
    if (t[key] === undefined) delete out[key];
    else out[key] = t[key];
  }
  return out as T;
}

function between(now: Node, from: Node, to: Node, scene: Scene): Node {
  const { style, props, m, parent, order, ...rest } = turnedBack(now, from, to);
  // where it is and what it is in belong together
  const moves = from.parent !== to.parent;
  const stays =
    moves && (now.parent !== from.parent || (to.parent !== null && !scene.get(to.parent)));
  const its = {
    style: turnedBack(now.style ?? {}, from.style ?? {}, to.style ?? {}),
    props: turnedBack(now.props, from.props, to.props),
  };
  return {
    ...rest,
    ...(stays ? { parent: now.parent, order: now.order, m: now.m } : { parent, order, m }),
    ...((to.style || now.style) && Object.keys(its.style).length ? { style: its.style } : {}),
    props: its.props,
  };
}

/** Turns `changes` back in `scene`, inside of a change of its own. */
export function takeBack(scene: Scene, changes: readonly Change[]): void {
  // those that hold others are there first
  const lost = changes.filter((c) => c.before && !c.after && !scene.get(c.id));
  const coming = new Map(lost.map((c) => [c.id, c.before as Node]));
  const bring = (node: Node) => {
    coming.delete(node.id);
    const parent = node.parent === null ? undefined : coming.get(node.parent);
    if (parent) bring(parent);
    const there = node.parent === null || scene.get(node.parent);
    scene.put(there ? node : { ...node, parent: null });
  };
  for (const node of [...coming.values()]) if (coming.has(node.id)) bring(node);

  for (const { id, before, after } of changes) {
    const now = scene.get(id);
    if (!now || !before || !after) continue;
    const next = between(now, after, before, scene);
    if (!same(next, now)) scene.put(next);
  }

  // what it made goes, unless somebody changed it since, or put something into it
  const made = changes.filter((c) => c.after && !c.before).map((c) => c.after as Node);
  const going = new Set<string>();
  for (const node of made) if (same(scene.get(node.id), node)) going.add(node.id);
  for (let some = true; some; ) {
    some = false;
    for (const id of going)
      if (scene.children(id).some((child) => !going.has(child.id))) {
        going.delete(id);
        some = true;
      }
  }
  for (const id of going) scene.remove(id);
}

/** Changes in the other direction: to make again what was taken back. */
export const reversed = (changes: readonly Change[]): Change[] =>
  changes.map(({ id, before, after }) => ({
    id,
    ...(after && { before: after }),
    ...(before && { after: before }),
  }));
