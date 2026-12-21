// The debugger's State view (statewalker/statewalker-platform#483), as the process debugger
// prototype's variant F: the stack drawn as a tree, beside the picked state.
//   left   every process alive so far as one outline: a process, its states, nested states. A
//          spawning state opens like a composite: its sub-states are the states of the process it
//          spawns (combined over the instances spawned there), then the spawned instances, each with
//          its own states. Active states are bold and their branches open by themselves, so the
//          stack is the bold chain from the root down.
//   right  the picked state: what it is, its status and visits in each instance it covers, its
//          breakpoint, goal, events (with why each fires) and spawned processes; below, the chart of
//          its sub-states, drawn by the process explorer prototype's state chart (a leaf has none:
//          no chart). Clicking a state on the chart picks it.
// Recorded runs and process descriptions (an HFSM config with no run) are explored the same way.
// A pick is an instance plus a path through its expanded definition: a path may pass a spawning
// state and continue in the sub-process, where it covers every instance spawned there.

import {
  cn,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@statewalker/core.ui.view-shadcn";
import { ChevronDown, ChevronRight, GitFork } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Instance, ProcessNode } from "../../src/debug-run.js";
import {
  chainOf,
  defOf,
  eventsOf,
  expandedDef,
  findNode,
  instOf,
  resolvePath,
  spawnedBy,
  stepAt,
} from "./model.js";
import type { DebugSession } from "./session.js";
import { type ActionDef, StateChart, type StateChartSpec } from "./state-chart.js";
import { ActorBadge, ConditionInput, fmtMs, short } from "./ui.js";

interface Pick {
  instance: string;
  /** [] = the process itself */
  path: string[];
}

/** What the State view shows: the picked state, else the picked process, else the active state. */
function picked(session: DebugSession): Pick {
  const { pinned, selectedPath } = session.state;
  if (pinned) return { instance: pinned, path: selectedPath ?? [] };
  const focus = session.focus();
  return { instance: focus, path: session.snapshot().paths[focus] ?? [] };
}

/** The keys from the process root down to `key` (root excluded, key included). */
function pathTo(node: ProcessNode, key: string): string[] | undefined {
  for (const c of node.children ?? []) {
    if (c.key === key) return [c.key];
    const sub = pathTo(c, key);
    if (sub) return [c.key, ...sub];
  }
  return undefined;
}

type Status = "running" | "done" | "waiting";
const STATUS_DOT: Record<Status, string> = {
  running: "bg-amber-500 animate-pulse",
  done: "bg-emerald-500",
  waiting: "bg-muted-foreground/50",
};

function useHelpers(session: DebugSession) {
  const { run, cursor } = session.state;
  const snap = session.snapshot();
  const status = (i: Instance): Status =>
    (snap.paths[i.id] ?? []).length > 0
      ? "running"
      : cursor >= 0 && cursor >= i.endedAt && i.endedAt > i.spawnedAt
        ? "done"
        : "waiting";
  const visitsOf = (inst: string, key: string) => {
    let n = 0;
    for (let i = 0; i <= cursor; i++)
      if (stepAt(run, i).instance === inst && stepAt(run, i).entered.includes(key)) n++;
    return n;
  };
  const alive = (i: Instance) => session.alive(i);
  /** the instances the spawning state `node` (under `parentKey`) spawned from any of `scope` */
  const spawnedIn = (scope: Instance[], node: ProcessNode, parentKey?: string) =>
    spawnedBy(run, alive, scope, node, parentKey);
  return { run, cursor, snap, status, visitsOf, alive, spawnedIn };
}

// ── the tree ──────────────────────────────────────────────────────────────────────────────────

function StateTree({ session }: { session: DebugSession }) {
  const { breakpoints } = session.state;
  const { run, snap, status, visitsOf, alive, spawnedIn } = useHelpers(session);
  const pick = picked(session);
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map());
  const box = useRef<HTMLDivElement>(null);

  // open by themselves: the active branches of every process, and the way to the pick
  const auto = new Set<string>();
  const openChain = (owner: string, keys: string[]) => {
    auto.add(`p:${owner}`);
    for (let i = 1; i <= keys.length; i++) auto.add(`${owner}|${keys.slice(0, i).join("/")}`);
  };
  for (const i of Object.values(run.instances).filter(alive)) {
    const path = snap.paths[i.id] ?? [];
    if (path.length || i.id === run.root) openChain(i.id, path);
  }
  openChain(pick.instance, pick.path.slice(0, -1));
  for (const i of chainOf(run, pick.instance)) {
    auto.add(`p:${i.id}`);
    if (i.parent && i.spawnedIn)
      openChain(i.parent, pathTo(defOf(run, instOf(run, i.parent).def), i.spawnedIn) ?? []);
  }
  const isOpen = (id: string) => toggled.get(id) ?? auto.has(id);
  const toggle = (id: string) => setToggled((m) => new Map(m).set(id, !isOpen(id)));

  const selectedId = pick.path.length
    ? `${pick.instance}|${pick.path.join("/")}`
    : `p:${pick.instance}`;
  // a new pick re-opens what a manual collapse hid on its way, and scrolls to it
  useEffect(() => {
    setToggled((m) => new Map([...m].filter(([id, open]) => open || !auto.has(id))));
    requestAnimationFrame(() => {
      const b = box.current;
      const el = b?.querySelector(`[data-id="${CSS.escape(selectedId)}"]`) as HTMLElement | null;
      if (!b || !el) return;
      const br = b.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      if (er.top < br.top || er.bottom > br.bottom) b.scrollTop += er.top - br.top - br.height / 3;
    });
  }, [selectedId]);

  const chevron = (id: string, show: boolean) =>
    show ? (
      <button
        type="button"
        aria-label="toggle"
        className="text-muted-foreground hover:text-foreground"
        onClick={() => toggle(id)}
      >
        {isOpen(id) ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      </button>
    ) : (
      <span className="w-3.5 shrink-0" />
    );

  const processRow = (inst: Instance, depth: number) => {
    const def = defOf(run, inst.def);
    const id = `p:${inst.id}`;
    const st = status(inst);
    const leaf = (snap.paths[inst.id] ?? []).at(-1);
    return (
      <li key={id}>
        <div
          data-id={id}
          className={cn(
            "flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pe-1 text-[13px] hover:bg-accent",
            selectedId === id && "bg-accent font-medium ring-1 ring-sky-500",
          )}
          style={{ paddingInlineStart: depth * 12 + 2 }}
        >
          {chevron(id, true)}
          <span className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[st])} title={st} />
          <button
            type="button"
            className="min-w-0 truncate text-start"
            onClick={() => session.select(inst.id)}
          >
            {def.label}
            {inst.item && (
              <span className="ms-1 font-mono text-[11px] text-muted-foreground">{inst.item}</span>
            )}
          </button>
          <span className="ms-auto truncate ps-2 font-mono text-[11px] text-muted-foreground">
            {leaf ? findNode(def, leaf)?.label : st}
          </span>
        </div>
        {isOpen(id) && (
          <ul>
            {(expandedDef(run, inst.def).children ?? []).map((c) =>
              stateRow(inst.id, [c.key], [inst], inst.def, c, depth + 1, false),
            )}
          </ul>
        )}
      </li>
    );
  };

  /**
   * A state under process `owner`, reached by `path`; `scope` = the instances it covers (one, or
   * every instance spawned below a spawning state), `def` = the definition that owns it.
   */
  const stateRow = (
    owner: string,
    path: string[],
    scope: Instance[],
    def: string,
    node: ProcessNode,
    depth: number,
    sub: boolean,
  ) => {
    const id = `${owner}|${path.join("/")}`;
    const key = node.key;
    const activeIn = scope.filter((i) => (snap.paths[i.id] ?? []).includes(key)).length;
    const leafActive = scope.some((i) => (snap.paths[i.id] ?? []).at(-1) === key);
    const visits = scope.reduce((n, i) => n + visitsOf(i.id, key), 0);
    const kids = node.spawns ? spawnedIn(scope, node, path.at(-2)) : [];
    const expandable = (node.children ?? []).length > 0;
    const bp = breakpoints.find((b) => b.kind === "state" && b.def === def && b.target === key);
    const many = scope.length !== 1;
    return (
      <li key={id}>
        <div
          data-id={id}
          className={cn(
            "group flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pe-1 text-[13px] hover:bg-accent",
            selectedId === id && "bg-accent ring-1 ring-sky-500",
            sub && "border-s-2 border-violet-500/40",
          )}
          style={{ paddingInlineStart: depth * 12 + 2 }}
        >
          {chevron(id, expandable)}
          <button
            type="button"
            aria-label="toggle breakpoint"
            onClick={() => session.toggleBreakpoint("state", def, key)}
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              bp
                ? bp.enabled
                  ? "bg-red-500"
                  : "border border-red-500"
                : "bg-red-500/30 opacity-0 group-hover:opacity-100",
            )}
          />
          <button
            type="button"
            className={cn(
              "min-w-0 truncate text-start",
              activeIn
                ? "font-semibold text-amber-700 dark:text-amber-300"
                : visits
                  ? "text-foreground"
                  : "text-muted-foreground",
              !activeIn && node.actor === "user" && "text-emerald-700 dark:text-emerald-400",
            )}
            onClick={() => session.select(owner, path)}
          >
            {leafActive && "▶ "}
            {node.label}
          </button>
          {node.spawns && (
            <span
              className="flex items-center gap-0.5 rounded border px-1 text-[10px] text-violet-700 dark:text-violet-300"
              title={`spawns ${run.defs[node.spawns]?.label}: done / spawned`}
            >
              <GitFork className="size-3" />
              {kids.length
                ? `${kids.filter((k) => status(k) === "done").length}/${kids.length}`
                : ""}
            </span>
          )}
          <span className="ms-auto truncate ps-2 font-mono text-[11px] text-muted-foreground">
            {activeIn
              ? many
                ? `active in ${activeIn}`
                : "active"
              : visits
                ? `×${visits}`
                : many && !scope.length
                  ? "none spawned"
                  : ""}
          </span>
        </div>
        {expandable && isOpen(id) && (
          <ul>
            {(node.children ?? []).map((c) =>
              node.spawns
                ? stateRow(owner, [...path, c.key], kids, node.spawns as string, c, depth + 1, true)
                : stateRow(owner, [...path, c.key], scope, def, c, depth + 1, sub),
            )}
            {kids.length > 0 && (
              <li
                className="py-0.5 text-[10px] text-muted-foreground uppercase"
                style={{ paddingInlineStart: (depth + 1) * 12 + 22 }}
              >
                spawned processes
              </li>
            )}
            {kids.map((k) => processRow(k, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div ref={box} className="h-full overflow-auto p-1">
      <ul className="min-w-0">{processRow(instOf(run, run.root), 0)}</ul>
    </div>
  );
}

// ── the picked state ──────────────────────────────────────────────────────────────────────────

function ProcessInfo({ session, inst }: { session: DebugSession; inst: Instance }) {
  const { run, cursor, status } = useHelpers(session);
  const def = defOf(run, inst.def);
  const st = status(inst);
  const parent = inst.parent ? instOf(run, inst.parent) : undefined;
  const events = run.steps.slice(0, cursor + 1).filter((s) => s.instance === inst.id).length;
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">{def.label}</span>
        {inst.item && <span className="rounded bg-muted px-1 font-mono">{inst.item}</span>}
        <span className="flex items-center gap-1 text-muted-foreground">
          <span className={cn("size-2 rounded-full", STATUS_DOT[st])} /> process · {st}
        </span>
      </div>
      <p className="text-muted-foreground">{def.summary}</p>
      {parent && inst.spawnedIn && (
        <p>
          spawned by{" "}
          <button
            type="button"
            className="text-sky-600 hover:underline"
            onClick={() =>
              session.select(parent.id, pathTo(defOf(run, parent.def), inst.spawnedIn as string))
            }
          >
            {defOf(run, parent.def).label}
            {parent.item ? ` ${parent.item}` : ""} ›{" "}
            {findNode(defOf(run, parent.def), inst.spawnedIn)?.label}
          </button>{" "}
          at <span className="font-mono">#{inst.spawnedAt}</span>
        </p>
      )}
      <p className="text-muted-foreground">
        {events} events so far
        {st === "done" &&
          ` · finished at #${inst.endedAt} after ${fmtMs(stepAt(run, inst.endedAt).at - stepAt(run, inst.spawnedAt).at)}`}
      </p>
    </div>
  );
}

function StateInfo({ session, pick }: { session: DebugSession; pick: Pick }) {
  const { run, cursor, snap, status, alive, spawnedIn } = useHelpers(session);
  if (!pick.path.length) return <ProcessInfo session={session} inst={instOf(run, pick.instance)} />;
  const r = resolvePath(run, alive, pick.instance, pick.path);
  const node = r.node;
  const key = node.key;
  const def = defOf(run, r.def);
  const bp = session.findBreakpoint("state", r.def, key);
  const events = eventsOf(def, key);
  const ids = new Set(r.instances.map((i) => i.id));
  const fired = (e: string) =>
    run.steps
      .slice(0, cursor + 1)
      .filter((s) => ids.has(s.instance) && s.event === e && s.exited.includes(key)).length;
  const kids = node.spawns ? spawnedIn(r.instances, node, pick.path.at(-2)) : [];
  const now = cursor >= 0 ? stepAt(run, cursor).at : 0;
  const one = r.instances.length === 1 ? r.instances[0] : undefined;
  const changes = one
    ? run.steps
        .slice(0, cursor + 1)
        .filter((s) => s.instance === one.id && s.from.includes(key) && s.changes.length)
        .slice(-5)
    : [];
  const owner = instOf(run, pick.instance);

  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">{node.label}</span>
        <ActorBadge actor={node.actor} />
        <span className="font-mono text-muted-foreground">{key}</span>
        <span className="ms-auto text-muted-foreground">
          {r.def === owner.def ? "in" : "sub-process of"} {defOf(run, owner.def).label}
          {owner.item && <span className="ms-1 font-mono">{owner.item}</span>}
          {r.def !== owner.def && <> · {def.label}</>}
        </span>
      </div>
      <p className="text-muted-foreground">{node.summary}</p>
      {/* per instance: status and visits */}
      <div className="space-y-0.5">
        {!r.instances.length && (
          <p className="text-muted-foreground">
            No {def.label} process spawned here yet: this is its definition.
          </p>
        )}
        {r.instances.map((inst) => {
          const entries = run.steps.filter(
            (s) => s.instance === inst.id && s.entered.includes(key),
          );
          const active = (snap.paths[inst.id] ?? []).includes(key);
          const enteredAt = active ? entries.filter((s) => s.index <= cursor).at(-1) : undefined;
          return (
            <div key={inst.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {!one && (
                <button
                  type="button"
                  className="flex w-28 items-center gap-1 truncate text-start hover:underline"
                  onClick={() => session.select(inst.id)}
                >
                  <span
                    className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[status(inst)])}
                  />
                  {inst.item ?? defOf(run, inst.def).label}
                </button>
              )}
              <span
                className={cn(
                  "rounded px-1.5 py-0.5",
                  active ? "bg-amber-500/15 text-amber-800 dark:text-amber-200" : "bg-muted",
                )}
              >
                {active && enteredAt
                  ? `active since #${enteredAt.index} · ${fmtMs(now - enteredAt.at)}`
                  : entries.some((s) => s.index <= cursor)
                    ? "visited"
                    : "not visited yet"}
              </span>
              <span className="flex items-center gap-1">
                {entries.map((s) => (
                  <button
                    type="button"
                    key={s.index}
                    onClick={() => session.jumpTo(s.index)}
                    className={cn(
                      "rounded border px-1 font-mono hover:bg-accent",
                      s.index > cursor && "opacity-40",
                      s.index === enteredAt?.index && "border-amber-500",
                    )}
                  >
                    #{s.index}
                  </button>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className={cn("rounded border px-1.5", bp && "border-red-500 text-red-600")}
        onClick={() => session.toggleBreakpoint("state", r.def, key)}
      >
        {bp ? "● break on entry" : "○ break on entry"}{" "}
        {!one && <span className="text-muted-foreground">(every {def.label})</span>}
      </button>
      {bp && (
        <ConditionInput
          className="ms-2 h-6 w-48 rounded border bg-transparent px-1 font-mono outline-none placeholder:text-muted-foreground/60"
          placeholder="condition, e.g. passages < 10"
          value={bp.condition}
          onCommit={(condition) => session.updateBreakpoint(bp.id, { condition })}
        />
      )}
      {node.goal && (
        <p>
          <span className="text-muted-foreground">goal:</span> {node.goal}
        </p>
      )}
      {events.length > 0 && (
        <div className="space-y-0.5">
          <span className="text-muted-foreground">events:</span>
          {events.map((e) => {
            const why = node.events?.[e.event];
            return (
              <div key={e.event} className="flex flex-wrap items-baseline gap-x-2">
                <span className="rounded bg-muted px-1.5 font-mono">
                  {e.event} → {e.to || "end"}
                  {fired(e.event) > 0 && (
                    <span className="ms-1 text-muted-foreground">×{fired(e.event)}</span>
                  )}
                </span>
                {why && (
                  <span className="text-muted-foreground">
                    {[why.source, why.trigger].filter(Boolean).join(" · ")}
                    {why.condition && <>: when {why.condition}</>}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {node.spawns && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="flex items-center gap-1 text-violet-700 dark:text-violet-300">
            <GitFork className="size-3" /> spawns {run.defs[node.spawns]?.label}:
          </span>
          {kids.map((k) => (
            <button
              type="button"
              key={k.id}
              onClick={() => session.select(k.id)}
              className="flex items-center gap-1 rounded border px-1.5 hover:bg-accent"
            >
              <span className={cn("size-1.5 rounded-full", STATUS_DOT[status(k)])} />
              {k.item}
            </button>
          ))}
          {!kids.length && <span className="text-muted-foreground">none yet</span>}
        </div>
      )}
      {changes.length > 0 && (
        <div className="font-mono text-[11px] text-muted-foreground">
          {changes.flatMap((s) =>
            s.changes.map((c) => (
              <div key={`${s.index}${c.key}`}>
                #{s.index} {c.key} = {short(c.after)}
              </div>
            )),
          )}
        </div>
      )}
    </div>
  );
}

function SubStateChart({ session, pick }: { session: DebugSession; pick: Pick }) {
  const { breakpoints } = session.state;
  const held = session.model.held ?? [];
  const { run, cursor, snap, alive, spawnedIn } = useHelpers(session);
  // shown only for a state with sub-states: StateView leaves the panel out for a leaf
  const containerPath = pick.path;
  // the container's sub-states live in these instances (the spawned ones, for a spawning state)
  const scope = resolvePath(run, alive, pick.instance, containerPath, true);
  const container = scope.node;
  const scopeKey = scope.instances.map((i) => i.id).join(",");
  const visits = useMemo(() => {
    const ids = new Set(scopeKey.split(","));
    const m = new Map<string, number>();
    for (let i = 0; i <= cursor; i++)
      if (ids.has(stepAt(run, i).instance))
        for (const k of stepAt(run, i).entered) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [run, cursor, scopeKey]);
  // times each sub-state transition was taken: a step that left `from` by `event`; an entry arrow,
  // each time the container was entered (a process root or a spawned process: when its instance started)
  const rootLike = container.spawns !== undefined || run.defs[scope.def]?.key === container.key;
  const taken = useMemo(() => {
    const ids = new Set(scopeKey.split(","));
    const m = new Map<string, number>();
    let entries = 0;
    for (let i = 0; i <= cursor; i++) {
      const st = stepAt(run, i);
      if (!ids.has(st.instance)) continue;
      for (const k of st.exited) m.set(`${k}|${st.event}`, (m.get(`${k}|${st.event}`) ?? 0) + 1);
      if (rootLike ? st.from.length === 0 && st.to.length > 0 : st.entered.includes(container.key))
        entries++;
    }
    for (const [from, event] of container.transitions ?? [])
      if (from === "") m.set(`|${event}`, entries);
    return m;
  }, [run, cursor, scopeKey, container, rootLike]);
  const ids = new Set(scope.instances.map((i) => i.id));
  const step = cursor >= 0 ? stepAt(run, cursor) : undefined;
  const active = [...new Set(scope.instances.flatMap((i) => snap.paths[i.id] ?? []))];
  const bps = new Set(
    breakpoints
      .filter((b) => b.kind === "state" && b.def === scope.def && b.enabled)
      .map((b) => b.target),
  );
  const many = scope.instances.length !== 1;

  // the chart of the container's sub-states, as the process explorer's state chart draws it
  const children = container.children ?? [];
  const keys = new Set(children.map((c) => c.key));
  const activeKey = active.find((k) => keys.has(k));
  const selected = pick.path.at(-1);
  const hit = step && ids.has(step.instance) ? session.hitAt(step.index) : undefined;
  const spec: StateChartSpec = {
    path: container.label,
    transitions: container.transitions ?? [],
    states: children.map((c) => {
      const kids = c.spawns ? spawnedIn(scope.instances, c, container.key) : [];
      const n = visits.get(c.key);
      return {
        key: c.key,
        label: c.label,
        ...(c.summary ? { summary: c.summary } : {}),
        ...(c.actor ? { actor: c.actor } : {}),
        composite: Boolean(c.children?.length) && !c.spawns,
        ...(c.spawns
          ? {
              workers: {
                process: run.defs[c.spawns]?.label ?? c.spawns,
                total: kids.length,
                running: kids.filter((k) => (snap.paths[k.id] ?? []).length > 0).length,
              },
            }
          : {}),
        ...(n ? { chips: [`visited ×${n}`] } : {}),
      };
    }),
    eventLabels: Object.fromEntries(
      children.flatMap((c) =>
        Object.entries(c.events ?? {}).flatMap(([event, e]) => (e.label ? [[event, e.label]] : [])),
      ),
    ),
    ...(activeKey ? { active: activeKey } : {}),
    visited: [...visits.keys()].filter((k) => keys.has(k)),
    edges: Object.fromEntries(
      (container.transitions ?? []).map(([from, event, to]) => {
        const why = children.find((c) => c.key === from)?.events?.[event];
        const pending = held.find(
          (h) => ids.has(h.instance) && h.event === event && from === activeKey,
        );
        return [
          `${from}|${event}|${to}`,
          {
            taken: taken.get(`${from}|${event}`) ?? 0,
            last: Boolean(
              step && ids.has(step.instance) && step.event === event && step.exited.includes(from),
            ),
            candidate: from !== "" && from === activeKey,
            ...(pending ? { pending: pending.instance } : {}),
            ...(why?.condition || why?.trigger ? { condition: why.condition ?? why.trigger } : {}),
          },
        ];
      }),
    ),
    breakpoints: Object.fromEntries(
      children.map((c) => [
        c.key,
        { on: bps.has(c.key), hit: hit?.kind === "state" && hit.target === c.key },
      ]),
    ),
    ...(selected && keys.has(selected) ? { inspected: selected } : {}),
    ...((selected && keys.has(selected) ? selected : activeKey)
      ? { focus: (selected && keys.has(selected) ? selected : activeKey) as string }
      : {}),
    actions: {
      state: { name: "state" },
      breakpoint: { name: "breakpoint" },
      workers: { name: "workers" },
      edge: { name: "edge" },
    },
  };
  const act = (def: ActionDef | undefined, extra: Record<string, unknown> = {}) => {
    const key = String(extra.key ?? "");
    if (def?.name === "state")
      session.select(
        pick.instance,
        key === container.key ? containerPath : [...containerPath, key],
      );
    else if (def?.name === "breakpoint") session.toggleBreakpoint("state", scope.def, key);
    else if (def?.name === "workers") session.select(pick.instance, [...containerPath, key]);
    // a held event's arrow: let it through
    else if (def?.name === "edge" && typeof extra.proposal === "string")
      session.release(extra.proposal);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-6 shrink-0 items-center border-b px-2 text-[11px] text-muted-foreground">
        {container.spawns
          ? `${container.label} spawns ${run.defs[container.spawns]?.label}: its states`
          : `Sub-states of ${container.label}`}
        {many &&
          ` · ${scope.instances.length} instances${scope.instances.length ? ", a token for each active one" : ""}`}
      </div>
      <div className="min-h-0 flex-1">
        <StateChart spec={spec} act={act} />
      </div>
    </div>
  );
}

export function StateView({ session }: { session: DebugSession }) {
  const { pinned } = session.state;
  const pick = picked(session);
  // a leaf has no sub-states: no chart panel, its info takes the whole height
  const subStates =
    (
      resolvePath(session.run, (i) => session.alive(i), pick.instance, pick.path).node.children ??
      []
    ).length > 0;
  return (
    <ResizablePanelGroup orientation="horizontal">
      <ResizablePanel defaultSize="38%" minSize="20%">
        <div className="flex h-full flex-col">
          <div className="flex h-6 shrink-0 items-center gap-2 border-b px-2 text-[11px] text-muted-foreground">
            processes and states
            {pinned && (
              <button
                type="button"
                className="ms-auto text-sky-600 hover:underline"
                onClick={() => session.pin(undefined)}
              >
                follow execution
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1">
            <StateTree session={session} />
          </div>
        </div>
      </ResizablePanel>
      <ResizableHandle />
      <ResizablePanel minSize="30%">
        <ResizablePanelGroup orientation="vertical">
          <ResizablePanel id="info" defaultSize="38%" minSize="15%">
            <div className="h-full overflow-auto p-2">
              <StateInfo session={session} pick={pick} />
            </div>
          </ResizablePanel>
          {subStates && (
            <>
              <ResizableHandle />
              <ResizablePanel id="chart" minSize="25%">
                <SubStateChart session={session} pick={pick} />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
