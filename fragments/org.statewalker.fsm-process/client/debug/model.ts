// The run model's helpers the debugger's page draws with (statewalker/statewalker-platform#483),
// as the process debugger prototype's variant F has them: finding states in a process tree, the
// definition with its spawning states opened like composites, resolving a picked path, and the
// flame tracks' rows (one per process, or per open state, with the state visits as blocks).

import {
  type Instance,
  type ProcessNode,
  type Run,
  type Snapshot,
  type Step,
  snapshotAt,
  snapshotsOf,
} from "../../src/debug-run.js";

/** The run's snapshots, computed once per run model. */
const cache = new WeakMap<Run, Snapshot[]>();
export function snapshotsFor(run: Run): Snapshot[] {
  const cached = cache.get(run);
  if (cached) return cached;
  const s = snapshotsOf(run);
  cache.set(run, s);
  return s;
}

export const snapshotOf = (run: Run, i: number) => snapshotAt(run, snapshotsFor(run), i);

/** A definition of the run; one named after `id` when the run has none by that name. */
export const defOf = (run: Run, id: string): ProcessNode => run.defs[id] ?? { key: id, label: id };

/** An instance of the run; a bare one when the run has none by that id. */
export const instOf = (run: Run, id: string): Instance =>
  run.instances[id] ?? { id, def: id, spawnedAt: 0, endedAt: 0, vars: {} };

/** Step `i` of the run (a caller reads only the steps it has). */
export const stepAt = (run: Run, i: number): Step => run.steps[i] as Step;

export function findNode(root: ProcessNode, key: string): ProcessNode | undefined {
  if (root.key === key) return root;
  for (const c of root.children ?? []) {
    const found = findNode(c, key);
    if (found) return found;
  }
  return undefined;
}

export function parentOf(root: ProcessNode, key: string): ProcessNode | undefined {
  for (const c of root.children ?? []) {
    if (c.key === key) return root;
    const found = parentOf(c, key);
    if (found) return found;
  }
  return undefined;
}

/** Every node, depth-first, with its depth (root = 0). */
export function walk(root: ProcessNode, depth = 0): { node: ProcessNode; depth: number }[] {
  return [{ node: root, depth }, ...(root.children ?? []).flatMap((c) => walk(c, depth + 1))];
}

/** The events a state can fire: the transitions leaving it in its parent. */
export function eventsOf(root: ProcessNode, key: string): { event: string; to: string }[] {
  return (parentOf(root, key)?.transitions ?? [])
    .filter(([from]) => from === key)
    .map(([, event, to]) => ({ event, to: to || "(exit)" }));
}

/** The instance and its ancestors, the instance first. */
export function chainOf(run: Run, id: string): Instance[] {
  const out: Instance[] = [];
  for (
    let i: Instance | undefined = run.instances[id];
    i;
    i = i.parent ? run.instances[i.parent] : undefined
  )
    out.push(i);
  return out;
}

const expanded = new WeakMap<ProcessNode, ProcessNode>();

/** The definition with every spawning state opened like a composite: its children and transitions
 * are those of the process it spawns (recursively), so a sub-process is explored like sub-states. */
export function expandedDef(run: Run, def: string): ProcessNode {
  const root = run.defs[def] as ProcessNode;
  const cached = expanded.get(root);
  if (cached) return cached;
  const open = (n: ProcessNode, seen: Set<string>): ProcessNode => {
    const child = n.spawns && !seen.has(n.spawns) ? run.defs[n.spawns] : undefined;
    if (child) {
      const inner = new Set(seen).add(n.spawns as string);
      return {
        ...n,
        children: (child.children ?? []).map((c) => open(c, inner)),
        ...(child.transitions ? { transitions: child.transitions } : {}),
      };
    }
    return n.children ? { ...n, children: n.children.map((c) => open(c, seen)) } : n;
  };
  const out = open(root, new Set([def]));
  expanded.set(root, out);
  return out;
}

/** What a path through the expanded definition of an instance refers to. */
export interface Resolved {
  /** The node at the end of the path (the process root for []). */
  node: ProcessNode;
  /** The process definition that owns that node. */
  def: string;
  /** The instances it refers to: one for the instance's own states, every spawned child below a
   * spawning state. */
  instances: Instance[];
}

/** The instances of `scope` spawned by the spawning state `node` (under `parentKey`). */
export function spawnedBy(
  run: Run,
  alive: (i: Instance) => boolean,
  scope: Instance[],
  node: ProcessNode,
  parentKey?: string,
): Instance[] {
  const ids = new Set(scope.map((i) => i.id));
  return Object.values(run.instances).filter(
    (c) =>
      c.parent &&
      ids.has(c.parent) &&
      c.def === node.spawns &&
      (c.spawnedIn === node.key || (parentKey !== undefined && c.spawnedIn === parentKey)) &&
      alive(c),
  );
}

/** Walks `path` from `instance`. Below a spawning state the walk continues in the processes it
 * spawned (those alive); `intoSpawn` also steps into them when the path ends on one. */
export function resolvePath(
  run: Run,
  alive: (i: Instance) => boolean,
  instance: string,
  path: string[],
  intoSpawn = false,
): Resolved {
  let insts = [run.instances[instance] as Instance];
  let def = insts[0]?.def as string;
  let node = expandedDef(run, def);
  path.forEach((key, i) => {
    node = (node.children ?? []).find((c) => c.key === key) ?? node;
    if (node.spawns && (i < path.length - 1 || intoSpawn)) {
      insts = spawnedBy(run, alive, insts, node, path[i - 1]);
      def = node.spawns;
    }
  });
  return { node, def, instances: insts };
}

// ── the flame tracks' rows ─────────────────────────────────────────────────────────────────────

/** A state's stay in one instance: entered at step `from`, left at step `to`. */
export interface Span {
  inst: string;
  key: string;
  /** The active path down to this state (its last key is `key`). */
  path: string[];
  depth: number;
  from: number;
  /** The step that left it; undefined while it is still active at the end of the run. */
  to?: number;
}

export function spansOf(run: Run): Span[] {
  const out: Span[] = [];
  const open = new Map<string, Span>();
  for (const s of run.steps) {
    for (let d = s.to.length; d < 16; d++) {
      const sp = open.get(`${s.instance}|${d}`);
      if (sp) {
        sp.to = s.index;
        open.delete(`${s.instance}|${d}`);
      }
    }
    s.to.forEach((key, depth) => {
      const id = `${s.instance}|${depth}`;
      const sp = open.get(id);
      if (sp && sp.key === key && !s.entered.includes(key)) return;
      if (sp) sp.to = s.index;
      const next: Span = {
        inst: s.instance,
        key,
        path: s.to.slice(0, depth + 1),
        depth,
        from: s.index,
      };
      open.set(id, next);
      out.push(next);
    });
  }
  return out;
}

export interface TrackRow {
  /** A process row's id is its instance id; a state row's is `instance|a/b/c`. */
  id: string;
  kind: "process" | "state";
  inst: Instance;
  /** [] for a process row. */
  path: string[];
  /** Indentation in the tree. */
  depth: number;
  open: boolean;
  /** It has sub-states or sub-processes to open into. */
  expandable: boolean;
  /** Lines of blocks it draws. */
  lines: number;
  /** The blocks drawn in this row, each on its line. */
  blocks: { span: Span; line: number }[];
}

export const rowId = (inst: string, path: string[]) =>
  path.length ? `${inst}|${path.join("/")}` : inst;

const startsWith = (path: string[], prefix: string[]) => prefix.every((k, i) => path[i] === k);

/** The state path in its parent that spawned `child` (undefined when it cannot be told). */
export function spawnPath(run: Run, child: Instance): string[] | undefined {
  if (!child.parent || !child.spawnedIn) return undefined;
  const path = snapshotOf(run, child.spawnedAt).paths[child.parent] ?? [];
  const at = path.indexOf(child.spawnedIn);
  return at < 0 ? undefined : path.slice(0, at + 1);
}

/** The rows, top to bottom. `shown(span)` / `alive(instance)` say what exists at the playhead (or,
 * ghosting the future, in the whole run); `open` holds the ids of the open rows. */
export function trackRows(
  run: Run,
  spans: Span[],
  open: Set<string>,
  shown: (s: Span) => boolean,
  alive: (i: Instance) => boolean,
): TrackRow[] {
  const rows: TrackRow[] = [];
  const byInst = new Map<string, Span[]>();
  for (const sp of spans) byInst.set(sp.inst, [...(byInst.get(sp.inst) ?? []), sp]);
  const kidsOf = (id: string) =>
    Object.values(run.instances).filter((i) => i.parent === id && alive(i));

  const subStates = (inst: string, prefix: string[]) => {
    const keys: string[] = [];
    for (const sp of byInst.get(inst) ?? [])
      if (
        sp.depth === prefix.length &&
        startsWith(sp.path, prefix) &&
        shown(sp) &&
        !keys.includes(sp.key)
      )
        keys.push(sp.key);
    return keys;
  };
  const stacked = (inst: string, prefix: string[]) =>
    (byInst.get(inst) ?? [])
      .filter((sp) => sp.depth >= prefix.length - 1 && startsWith(sp.path, prefix))
      .map((span) => ({ span, line: span.depth - Math.max(prefix.length - 1, 0) }));
  const linesOf = (blocks: { line: number }[]) => Math.max(1, ...blocks.map((b) => b.line + 1));

  const addProcess = (inst: Instance, depth: number) => {
    const isOpen = open.has(inst.id);
    const kids = kidsOf(inst.id);
    const blocks = isOpen ? [] : stacked(inst.id, []);
    rows.push({
      id: inst.id,
      kind: "process",
      inst,
      path: [],
      depth,
      open: isOpen,
      expandable: subStates(inst.id, []).length > 0,
      lines: linesOf(blocks),
      blocks,
    });
    const placed = new Set<string>();
    if (isOpen) addStates(inst, [], depth + 1, kids, placed);
    for (const k of kids) if (!placed.has(k.id)) addProcess(k, depth + 1);
  };

  const addStates = (
    inst: Instance,
    prefix: string[],
    depth: number,
    kids: Instance[],
    placed: Set<string>,
  ) => {
    for (const key of subStates(inst.id, prefix)) {
      const path = [...prefix, key];
      const id = rowId(inst.id, path);
      const isOpen = open.has(id);
      const spawned = kids.filter((k) => spawnPath(run, k)?.join("/") === path.join("/"));
      const blocks = isOpen
        ? stacked(inst.id, path).filter((b) => b.span.depth === path.length - 1)
        : stacked(inst.id, path);
      rows.push({
        id,
        kind: "state",
        inst,
        path,
        depth,
        open: isOpen,
        expandable: subStates(inst.id, path).length > 0 || spawned.length > 0,
        lines: linesOf(blocks),
        blocks,
      });
      if (!isOpen) continue;
      addStates(inst, path, depth + 1, kids, placed);
      for (const k of spawned) {
        placed.add(k.id);
        addProcess(k, depth + 1);
      }
    }
  };

  const root = run.instances[run.root];
  if (root) addProcess(root, 0);
  return rows;
}
