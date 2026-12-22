// The debugger's flame tracks (statewalker/statewalker-platform#483), as the process debugger
// prototype's variant F draws them. On the left a tree of processes and their states, one track
// per row (see multi/track-rows.ts): a closed process or state is one track with every state below
// it as a block, nested states stacked below their parent like call frames; opening it gives each
// sub-state its own row. A child process is a row under its parent process, or under the state
// that spawned it (dashed connector) when that state is open. Only what has happened up to the playhead is drawn, so tracks appear as
// the run spawns them ("ghost the future" shows the whole recording faded).
// Navigation as in Chrome DevTools flame charts: wheel = zoom around the pointer, drag = pan,
// Shift+wheel = scroll the tracks, horizontal swipe = pan, W/S zoom, A/D pan.

// The playhead is dragged with Dragology (declarative dragging): its state is the cursor the
// server holds; a drag snaps it to the steps in view, and the drop moves the cursor there.

import { cn } from "@statewalker/core.ui.view-shadcn";
import { type Draggable, DraggableRenderer, translate } from "dragology";
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDot,
  Circle as CircleIcon,
  GitFork,
} from "lucide-react";
import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Instance } from "../../src/debug-run.js";
import { defOf, findNode, instOf, spansOf, stepAt, type TrackRow, trackRows } from "./model.js";
import { type DebugSession, inDebugger } from "./session.js";
import { ACTOR_CLASS, ACTOR_FILL, fmtMs } from "./ui.js";

export type Scale = "time" | "events";

const TREE_W = 240;
const ROW = 20;
const MARKS = 8; // the event marks strip on top of each track
const TRACK_PAD = 6;
const HEADER_H = 40;

/** "Nice" tick step for a span of `range` units. */
function tickStep(range: number, scale: Scale) {
  const raw = range / 8;
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  return scale === "events" ? Math.max(1, Math.round(step)) : step;
}

/** The playhead's knob on the ruler: dragged between the steps at `xs` (their x by step). */
type Head = { step: number };
function playhead(xs: Map<number, number>, xOf: (step: number) => number): Draggable<Head> {
  const targets = [...xs.keys()].map((step) => ({ step }));
  return ({ state, d }) => (
    <g>
      <g
        id="playhead"
        transform={translate(xOf(state.step), 0)}
        style={{ pointerEvents: "all", cursor: "ew-resize" }}
        dragologyOnDrag={() => d.closest(targets)}
      >
        <rect x={-7} y={0} width={14} height={20} fill="transparent" />
        <path d="M-6,0 L6,0 L6,8 L0,14 L-6,8 z" className="fill-red-500" />
      </g>
    </g>
  );
}

export function FlameTracks({
  session,
  scale,
  ghost,
}: {
  session: DebugSession;
  scale: Scale;
  ghost: boolean;
}) {
  const { run, cursor, pinned, selectedPath, breakpoints } = session.state;
  const steps = run.steps;
  const unit = (i: number) => (i < 0 ? 0 : scale === "time" ? (steps[i]?.at ?? 0) : i);
  const total = Math.max(scale === "time" ? run.duration : steps.length - 1, 1);
  const [view, setView] = useState({ start: -total * 0.01, end: total * 1.01 });
  /** the open rows of the tree: process ids, `instance|a/b` for states */
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [width, setWidth] = useState(800);
  const scroller = useRef<HTMLDivElement>(null);
  const chartArea = useRef<HTMLDivElement>(null);
  const focus = session.focus();

  // a new run or scale shows everything again
  useEffect(() => setView({ start: -total * 0.01, end: total * 1.01 }), [run, scale]);
  useLayoutEffect(() => {
    const el = chartArea.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const span = view.end - view.start;
  const px = (u: number) => ((u - view.start) / span) * width;
  const toUnit = (x: number) => view.start + (x / width) * span;
  const clampView = (start: number, len: number) => {
    const l = Math.min(Math.max(len, scale === "events" ? 3 : 200), total * 1.2);
    const s = Math.min(Math.max(start, -total * 0.1), total * 1.1 - l);
    return { start: s, end: s + l };
  };
  const zoomAt = (anchorUnit: number, factor: number) => {
    const len = span * factor;
    setView(clampView(anchorUnit - (anchorUnit - view.start) * (len / span), len));
  };
  const pan = (dxPx: number) => setView(clampView(view.start + (dxPx / width) * span, span));

  // wheel: non-passive, so the page does not scroll
  const viewRef = useRef({ zoomAt, pan, toUnit });
  viewRef.current = { zoomAt, pan, toUnit };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left - TREE_W;
      if (x < 0) return; // over the tree: ordinary vertical scroll
      e.preventDefault();
      if (e.shiftKey) el.scrollTop += e.deltaY || e.deltaX;
      else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) viewRef.current.pan(e.deltaX);
      else viewRef.current.zoomAt(viewRef.current.toUnit(x), Math.exp(e.deltaY * 0.0015));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  // w/s zoom and a/d pan, in the debugger that has the focus (a stable ref: the debugger's root)
  const root = session.root;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!inDebugger(e, root)) return;
      const mid = viewRef.current.toUnit(width / 2);
      if (e.key === "w") viewRef.current.zoomAt(mid, 0.8);
      else if (e.key === "s") viewRef.current.zoomAt(mid, 1.25);
      else if (e.key === "a") viewRef.current.pan(-width * 0.15);
      else if (e.key === "d") viewRef.current.pan(width * 0.15);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [width, root]);

  // drag to pan (a click without movement still reaches the blocks)
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    // the playhead's knob is dragged by itself
    if ((e.target as Element).closest?.("[data-playhead]")) return;
    drag.current = { x: e.clientX, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.buttons !== 1) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 2) d.moved = true;
    if (d.moved) {
      pan(-dx);
      d.x = e.clientX;
    }
  };
  const wasDrag = () => drag.current?.moved === true;

  // ── layout of the tracks ──
  const spans = useMemo(() => spansOf(run), [run]);
  const visible = (i: Instance) => ghost || session.alive(i);
  const rows = trackRows(run, spans, open, (sp) => ghost || sp.from <= cursor, visible);
  const tracks: (TrackRow & { top: number; h: number; marks: number })[] = [];
  let y = 0;
  for (const r of rows) {
    const marks = r.kind === "process" ? MARKS : 0;
    const h = marks + r.lines * ROW + (r.kind === "process" ? TRACK_PAD : 2);
    tracks.push({ ...r, top: y, h, marks });
    y += h;
  }
  /** a process's own row: its event marks and the playhead label go there */
  const trackOf = new Map(tracks.filter((t) => t.kind === "process").map((t) => [t.inst.id, t]));
  const blocks = tracks.flatMap((t) =>
    t.blocks.map((b) => ({ span: b.span, top: t.top + t.marks + b.line * ROW })),
  );
  const toggle = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const height = y;
  const snap = session.snapshot();
  const playX = px(unit(cursor));
  const step = cursor >= 0 ? stepAt(run, cursor) : undefined;

  // ruler ticks
  const tick = tickStep(span, scale);
  const ticks: number[] = [];
  for (let t = Math.ceil(view.start / tick) * tick; t <= view.end; t += tick) ticks.push(t);

  const jumpToUnit = (u: number) => {
    let best = -1;
    for (let i = 0; i < steps.length; i++) if (unit(i) <= u) best = i;
    session.jumpTo(best);
  };

  // the playhead's targets: the steps in view, at most one per 3 px (and the cursor's own)
  const xs = new Map<number, number>([[cursor, px(unit(cursor))]]);
  let lastX = Number.NEGATIVE_INFINITY;
  for (let i = -1; i < steps.length; i++) {
    const x = px(unit(i));
    if (x < 0 || x > width || x - lastX < 3) continue;
    xs.set(i, x);
    lastX = x;
  }
  const head = playhead(xs, (step) => xs.get(step) ?? px(unit(step)));

  const status = (i: Instance) => {
    if (!session.alive(i)) return <CircleIcon className="size-3 text-muted-foreground/40" />;
    if (
      cursor >= i.endedAt &&
      i.endedAt > i.spawnedAt &&
      (snap.paths[i.id]?.length ?? 0) === 0 &&
      cursor >= 0
    )
      return <CircleCheck className="size-3 text-emerald-500" />;
    if ((snap.paths[i.id]?.length ?? 0) === 0)
      return <CircleIcon className="size-3 text-muted-foreground" />;
    return <CircleDot className="size-3 text-amber-500" />;
  };

  return (
    // a time axis runs left to right in either direction (its x comes from the pointer's clientX)
    <div
      ref={scroller}
      dir="ltr"
      className="relative h-full overflow-x-hidden overflow-y-auto select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => setTimeout(() => (drag.current = null))}
    >
      {/* header: ruler + every event of the run */}
      <div className="sticky top-0 z-20 flex border-b bg-background" style={{ height: HEADER_H }}>
        <div
          className="flex shrink-0 items-end border-e bg-muted/30 px-2 pb-1 text-[11px] text-muted-foreground"
          style={{ width: TREE_W }}
        >
          processes and states · {tracks.length} tracks
        </div>
        <div ref={chartArea} className="relative min-w-0 flex-1 overflow-hidden">
          <button
            type="button"
            className="absolute inset-x-0 top-0 h-5 cursor-pointer border-b bg-muted/30"
            onClick={(e) =>
              !wasDrag() &&
              jumpToUnit(toUnit(e.clientX - e.currentTarget.getBoundingClientRect().left))
            }
            title="click: move the playhead · wheel: zoom · drag: pan"
          >
            {ticks.map((t) => (
              <span
                key={t}
                className="absolute top-0.5 border-s border-border ps-1 font-mono text-[10px] text-muted-foreground"
                style={{ left: px(t) }}
              >
                {scale === "time" ? fmtMs(Math.round(t)) : `#${Math.round(t)}`}
              </span>
            ))}
          </button>
          {steps.map((s) =>
            !ghost && s.index > cursor ? null : (
              <button
                type="button"
                key={s.index}
                onClick={() => !wasDrag() && session.jumpTo(s.index)}
                title={`#${s.index} ${s.instance}: ${s.event}${s.spawned.length ? ` · spawns ${s.spawned.join(", ")}` : ""}${s.note ? ` — ${s.note}` : ""}`}
                className={cn(
                  "absolute top-[25px] size-2.5 rotate-45 border border-background",
                  ACTOR_FILL[s.actor],
                  session.hitAt(s.index) && "ring-2 ring-red-500",
                  s.index > cursor && "opacity-30",
                  s.instance === focus && "ring-1 ring-foreground/60",
                )}
                style={{ left: px(unit(s.index)) - 5 }}
              />
            ),
          )}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-red-500"
            style={{ left: playX }}
          />
          <div data-playhead className="pointer-events-none absolute inset-0">
            <DraggableRenderer
              draggable={head}
              state={{ step: cursor }}
              onDropState={(s) => s.step !== cursor && session.jumpTo(s.step)}
              width={width}
              height={HEADER_H}
            />
          </div>
        </div>
      </div>

      {/* body */}
      <div className="relative" style={{ height }}>
        {/* tree: processes, their states when open, sub-processes */}
        {tracks.map((t) => {
          const def = defOf(run, t.inst.def);
          const node = t.kind === "state" ? findNode(def, t.path.at(-1) as string) : undefined;
          const picked =
            t.kind === "state" &&
            t.inst.id === focus &&
            selectedPath?.join("/") === t.path.join("/");
          const what =
            t.kind === "process" ? "its states" : "its sub-states and the processes it spawned";
          return (
            <div
              key={t.id}
              className={cn(
                "absolute inset-s-0 flex items-start gap-1 border-e border-b bg-background px-1 pt-0.5 text-xs hover:bg-accent",
                t.kind === "process" && t.inst.id === focus && "bg-sky-500/10",
                picked && "bg-sky-500/15",
              )}
              style={{
                top: t.top,
                height: t.h,
                width: TREE_W,
                paddingInlineStart: 4 + t.depth * 12,
              }}
            >
              <button
                type="button"
                title={
                  t.open
                    ? `close: ${what} back on one track`
                    : `open: ${what}, each on its own track`
                }
                className={cn("mt-0.5 rounded hover:bg-muted", !t.expandable && "invisible")}
                onClick={() => toggle(t.id)}
              >
                {t.open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
              </button>
              {t.kind === "process" ? (
                <button
                  type="button"
                  onClick={() => session.pin(t.inst.id)}
                  className="flex min-w-0 flex-1 items-start gap-1 text-start"
                >
                  <span className="mt-0.5">{status(t.inst)}</span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block truncate font-medium",
                        t.inst.id === focus && "text-sky-700 dark:text-sky-300",
                      )}
                    >
                      {def.label}
                    </span>
                    {(t.inst.item ?? (t.inst.parent ? t.inst.id : undefined)) && (
                      <span className="block truncate font-mono text-[10px] text-muted-foreground">
                        {t.inst.item ?? t.inst.id}
                      </span>
                    )}
                  </span>
                  {t.inst.id === pinned && (
                    <span className="mt-0.5 ms-auto text-[9px] text-sky-600 uppercase">pinned</span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => session.select(t.inst.id, t.path)}
                  className="flex min-w-0 flex-1 items-center gap-1 text-start leading-4"
                >
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-sm border",
                      ACTOR_CLASS[node?.actor ?? "system"],
                    )}
                  />
                  {node?.spawns && <GitFork className="size-3 shrink-0 text-violet-500" />}
                  <span
                    className={cn(
                      "truncate",
                      (snap.paths[t.inst.id] ?? []).join("/").startsWith(t.path.join("/")) &&
                        session.alive(t.inst) &&
                        "font-semibold",
                    )}
                  >
                    {node?.label ?? t.path.at(-1)}
                  </span>
                </button>
              )}
            </div>
          );
        })}

        {/* chart */}
        <div className="absolute top-0 inset-e-0 bottom-0 overflow-hidden" style={{ left: TREE_W }}>
          {tracks.map((t) => (
            <div
              key={t.id}
              className={cn(
                "absolute inset-x-0 border-b",
                t.kind === "state" && "border-dashed border-border/60",
                t.kind === "process" && t.inst.id === focus && "bg-sky-500/5",
              )}
              style={{ top: t.top, height: t.h }}
            />
          ))}
          {/* an open process: its lifetime on its own row, its states on the rows below */}
          {tracks.map((t) => {
            if (t.kind !== "process" || !t.open || !(ghost || session.alive(t.inst))) return null;
            const from = Math.max(t.inst.spawnedAt, 0);
            const ended = cursor >= t.inst.endedAt && (snap.paths[t.inst.id]?.length ?? 0) === 0;
            const left = px(unit(from));
            const right = px(unit(ghost || ended ? t.inst.endedAt : cursor));
            return (
              <div
                key={`life-${t.id}`}
                className="pointer-events-none absolute h-1.5 rounded-full bg-muted-foreground/30"
                style={{
                  left,
                  width: Math.max(right - left, 2),
                  top: t.top + t.marks + ROW / 2 - 3,
                }}
              />
            );
          })}
          {/* spawn connectors: from the spawning state's block down to the child's track */}
          {tracks.map((t) => {
            const inst = t.inst;
            const parent = inst.parent ? trackOf.get(inst.parent) : undefined;
            if (t.kind !== "process" || !parent || !inst.spawnedIn) return null;
            const from = blocks.find(
              (b) =>
                b.span.inst === inst.parent &&
                b.span.key === inst.spawnedIn &&
                b.span.from <= inst.spawnedAt &&
                (b.span.to === undefined || b.span.to >= inst.spawnedAt),
            );
            const y1 = from ? from.top + ROW : parent.top + parent.marks;
            const x = px(unit(inst.spawnedAt));
            const future = inst.spawnedAt > cursor;
            return (
              <div
                key={`c-${inst.id}`}
                className={cn("pointer-events-none absolute", future && "opacity-30")}
                style={{ left: x, top: y1, height: t.top + MARKS + 2 - y1 }}
              >
                <div className="h-full border-s border-dashed border-violet-500" />
                <GitFork className="absolute -bottom-1 -inset-s-[5px] size-2.5 text-violet-500" />
              </div>
            );
          })}
          {/* per-track event marks */}
          {steps.map((s) => {
            const t = trackOf.get(s.instance);
            if (!t || (!ghost && s.index > cursor)) return null;
            return (
              <span
                key={`m-${s.index}`}
                className={cn(
                  "pointer-events-none absolute h-1.5 w-0.5",
                  ACTOR_FILL[s.actor],
                  s.index > cursor && "opacity-30",
                )}
                style={{ left: px(unit(s.index)), top: t.top + 1 }}
              />
            );
          })}
          {/* state blocks */}
          {blocks.map(({ span: sp, top }) => {
            if (!ghost && sp.from > cursor) return null;
            const inst = instOf(run, sp.inst);
            const def = defOf(run, inst.def);
            const node = findNode(def, sp.key);
            const done = sp.to !== undefined && sp.to <= cursor;
            const live = !done && sp.from <= cursor;
            const endU = done || ghost ? unit(sp.to ?? steps.length - 1) : unit(cursor);
            const left = px(unit(sp.from));
            const w = Math.max(px(endU) - left, live ? 8 : 2);
            if (left > width + 50 || left + w < -50) return null;
            const bp = breakpoints.some(
              (b) => b.kind === "state" && b.def === inst.def && b.target === sp.key && b.enabled,
            );
            const selected =
              sp.inst === focus &&
              selectedPath?.length === sp.depth + 1 &&
              selectedPath.at(-1) === sp.key;
            return (
              <button
                type="button"
                key={`${sp.inst}|${sp.depth}|${sp.from}`}
                onClick={() => {
                  if (wasDrag()) return;
                  session.select(sp.inst, sp.path);
                }}
                onDoubleClick={() => session.jumpTo(sp.from)}
                title={`${def.label}${inst.item ? ` ${inst.item}` : ""} › ${node?.label ?? sp.key} · #${sp.from}${sp.to !== undefined ? `–#${sp.to} · ${fmtMs((steps[sp.to]?.at ?? 0) - (steps[sp.from]?.at ?? 0))}` : " · running"} · double-click: jump to its entry`}
                className={cn(
                  "absolute overflow-hidden rounded-[3px] border px-1 text-start text-[11px] leading-[16px] whitespace-nowrap",
                  ACTOR_CLASS[node?.actor ?? "system"],
                  live && "border-amber-500 ring-1 ring-amber-500",
                  live && "rounded-e-none border-e-0 border-dashed",
                  sp.from > cursor && "opacity-30",
                  bp && "border-s-[3px] border-s-red-500",
                  selected && "outline-2 outline-sky-500",
                )}
                style={{ left, width: w, top: top + 1, height: ROW - 2 }}
              >
                {node?.spawns && (
                  <GitFork className="me-0.5 inline size-3 align-[-2px] text-violet-500" />
                )}
                {node?.label ?? sp.key}
              </button>
            );
          })}
          {/* playhead */}
          <div
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-red-500/80"
            style={{ left: playX }}
          />
          {step && (
            <div
              className="pointer-events-none absolute rounded bg-red-500 px-1 text-[10px] text-white"
              style={{ left: playX + 4, top: (trackOf.get(step.instance)?.top ?? 0) + 2 }}
            >
              {step.event}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
