// The state chart of the process explorer prototype (statewalker/statewalker-platform#483), the
// debugger's chart of a state's sub-states: one composite state's transitions, laid out by
// @statewalker/fsm-charts (vendored dagre) and drawn as SVG with theme tokens. The theme's primary
// marks the active state, the events possible now (dashed) and the held event the run takes next
// (solid; click to release); a chart colour marks user stops; the last event taken is drawn in the foreground colour.
// Every arrow is labelled, entries from the initial point too ("*" for the default entry).
// Events from one state to the same target share one arrow, labelled "N events"; hovering or
// clicking its label lists them. Clicking a label picks that arrow: it is drawn dotted in the
// theme's primary, its source and target with a dotted primary border, until clicked again.

import { cn, Tooltip, TooltipContent, TooltipTrigger } from "@statewalker/core.ui.view-shadcn";
import { buildFlatCharts } from "@statewalker/fsm-charts/layout";
import * as lodash from "lodash-es";
import { GitFork, Layers, Sparkles, UserRound } from "lucide-react";
import { Popover } from "radix-ui";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

/** An action the chart runs: its name, and what the click adds (`{ key }` or `{ event }`). */
export interface ActionDef {
  name: string;
  context?: Record<string, unknown>;
}

type Transition = [string, string, string];

/** A state of the chart. */
export interface ChartStateSpec {
  key: string;
  label: string;
  summary?: string;
  actor?: string;
  composite?: boolean;
  /** A composite with no handler of its own: it only groups its `group` children. */
  group?: number;
  /** Sub-process: worker counts. */
  workers?: { process: string; total: number; running: number };
  chips?: string[];
  isNew?: boolean;
}

/** An arrow's state: possible now, held, the last taken, how many times taken. */
export interface ChartEdgeSpec {
  candidate?: boolean;
  /** Held proposal id: clicking the label releases it. */
  pending?: string;
  last?: boolean;
  taken?: number;
  condition?: string;
}

/** One composite state's chart. */
export interface StateChartSpec {
  /** The composite state drawn, passed back in actions. */
  path: string;
  transitions: Transition[];
  states: ChartStateSpec[];
  eventLabels: Record<string, string>;
  active?: string;
  visited?: string[];
  /** Keyed `${from}|${event}|${to}` with "" for initial/final. */
  edges?: Record<string, ChartEdgeSpec>;
  /** Present → every node shows a breakpoint toggle. */
  breakpoints?: Record<string, { on: boolean; hit?: boolean }>;
  inspected?: string;
  /** The state of this chart on the inspected state's path: centred in its horizontal scroll. */
  focus?: string;
  /** The renderer adds `{ key }` (state, breakpoint, workers) or `{ event, proposal }` (edge). */
  actions?: { state?: ActionDef; edge?: ActionDef; breakpoint?: ActionDef; workers?: ActionDef };
}

const NEW_TIP = "New at this model level: not in the level before";

/** Wraps `children` in a shadcn tooltip when there is a text. */
function Tip({ text, children }: { text?: string; children: ReactNode }) {
  if (!text) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="max-w-xs">{text}</TooltipContent>
    </Tooltip>
  );
}

/** The breakpoint dot before a state's name: red when set, ringed when the run stopped on it. */
function BreakpointDot({
  on,
  hit,
  onToggle,
}: {
  on: boolean;
  hit?: boolean;
  onToggle: () => void;
}) {
  return (
    <Tip
      text={
        on ? "Remove the breakpoint" : "Breakpoint: pause the process when it enters this state"
      }
    >
      <button
        type="button"
        aria-label="breakpoint"
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className={cn(
          "size-2.5 shrink-0 rounded-full border transition-colors",
          on
            ? "border-destructive bg-destructive"
            : "border-muted-foreground/40 bg-transparent hover:border-destructive hover:bg-destructive/40",
          hit && "ring-2 ring-destructive/40 ring-offset-1 ring-offset-background",
        )}
      />
    </Tip>
  );
}

const NODE_W = 210;
const NODE_H = 92;
const PSEUDO = 16;
/** The node's foreignObject reaches RING px beyond the node: the active ring is drawn outside it. */
const RING = 8;
const INITIAL = "<initial>";
const FINAL = "<final>";

type Act = (def: ActionDef | undefined, extra?: Record<string, unknown>) => void;
type Point = { x: number; y: number };

/** Centre `node` in the horizontal scroll of `box` (a chart wider than its pane). */
function centre(box: HTMLElement | null, node: HTMLElement | null) {
  if (!box || !node) return;
  const b = box.getBoundingClientRect();
  const n = node.getBoundingClientRect();
  box.scrollLeft += n.left - b.left - (b.width - n.width) / 2;
}

/** Smooth path through dagre's points (Catmull-Rom → cubic Bézier). */
function curve(points: Point[]) {
  if (points.length < 3) return `M${points.map((p) => `${p.x},${p.y}`).join(" L")}`;
  const at = (i: number) => points[Math.max(0, Math.min(i, points.length - 1))] as Point;
  let d = `M${at(0).x},${at(0).y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    d += ` C${p1.x + (p2.x - p0.x) / 6},${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6},${p2.y - (p3.y - p1.y) / 6} ${p2.x},${p2.y}`;
  }
  return d;
}

const keyOf = (from: string, event: string, to: string) =>
  `${from === INITIAL ? "" : from}|${event}|${to === FINAL ? "" : to}`;

/** One arrow per source and target: the events that take it, in order. `id` stands for the arrow in the layout. */
interface Arrow {
  id: string;
  from: string;
  to: string;
  events: string[];
}

function arrowsOf(transitions: StateChartSpec["transitions"]): Arrow[] {
  const byPair = new Map<string, Arrow>();
  for (const [from, event, to] of transitions) {
    const pair = `${from}|${to}`;
    const arrow = byPair.get(pair) ?? { id: "", from, to, events: [] };
    byPair.set(pair, arrow);
    arrow.events.push(event);
  }
  for (const a of byPair.values()) a.id = a.events.join("+");
  return [...byPair.values()];
}

const arrowLabel = (spec: StateChartSpec, a: Arrow) =>
  a.events.length > 1
    ? `${a.events.length} events`
    : (spec.eventLabels[a.events[0] ?? ""] ?? a.events[0] ?? "");

/** The chart's arrows (keyed as the layout's edges are) and their layout. */
export function chartLayout(spec: StateChartSpec) {
  const arrows = new Map(arrowsOf(spec.transitions).map((a) => [keyOf(a.from, a.id, a.to), a]));
  return { g: layout(spec, arrows), arrows };
}

function layout(spec: StateChartSpec, arrows: Map<string, Arrow>) {
  let n = 0;
  return buildFlatCharts({
    lodash,
    newId: (p: string) => `${p}${++n}`,
    direction: "lr",
    padding: [18, 18],
    transitions: [...arrows.values()].map((a) => [a.from, a.id, a.to]),
    getStateParams: (key: string) =>
      key === INITIAL || key === FINAL
        ? { width: PSEUDO, height: PSEUDO, key, text: key }
        : { width: NODE_W, height: NODE_H, key, text: key },
    getTransitionParams: (from: string, event: string, to: string) => ({
      width: Math.max(
        34,
        arrowLabel(spec, arrows.get(keyOf(from, event, to)) as Arrow).length * 6.6 + 16,
      ),
      height: 20,
      // centred on its own path: dagre's default ("r", beside the line) shifts every label after
      // spacing them, and a self-loop's label (spaced as a node of its own) lands on its neighbour
      labelpos: "c",
      from,
      event,
      to,
      text: event,
    }),
  });
}

export function StateChart({ spec, act }: { spec: StateChartSpec; act: Act }) {
  const layoutKey = JSON.stringify([spec.transitions, spec.eventLabels]);
  const { g, arrows } = useMemo(() => chartLayout(spec), [layoutKey]);
  const activeRef = useRef<HTMLDivElement>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  /** The picked arrow (its key), drawn with its source and target in the focus colour. */
  const [picked, setPicked] = useState<string>();
  /** The arrow whose event list is open; `pinned` when opened by a click (it stays until closed). */
  const [list, setList] = useState<{ key: string; pinned: boolean }>();
  // The active state after a transition, and the state on the inspected state's path (that state
  // or its ancestor drawn here), are centred in this chart's own horizontal scroll: every chart on
  // the path shows its part of it. The inspected state's panel scrolls itself into view vertically
  // (catalog Section), so no chart moves the page up or down.
  useEffect(() => centre(boxRef.current, activeRef.current), [spec.active]);
  useEffect(() => centre(boxRef.current, focusRef.current), [spec.focus]);

  const edges = spec.edges ?? {};
  const visited = new Set(spec.visited ?? []);
  const states = new Map(spec.states.map((s) => [s.key, s]));
  /** An arrow's display state: what any of its events is (held, possible, last taken), times taken summed. */
  const stateOf = (a: Arrow) => {
    const each = a.events.map((ev) => edges[keyOf(a.from, ev, a.to)] ?? {});
    return {
      candidate: each.some((s) => s.candidate),
      pending: each.find((s) => s.pending)?.pending,
      last: each.some((s) => s.last),
      taken: each.reduce((n, s) => n + (s.taken ?? 0), 0),
      condition: each.length === 1 ? each[0]?.condition : undefined,
    };
  };
  const pickedArrow = picked ? arrows.get(picked) : undefined;
  const ends = new Set(pickedArrow ? [pickedArrow.from || INITIAL, pickedArrow.to || FINAL] : []);
  const pick = (key: string) => setPicked((p) => (p === key ? undefined : key));
  // a press anywhere but the picked label or its event list drops the pick (another label's press
  // drops it too, then its click picks that one)
  useEffect(() => {
    if (!picked) return;
    const sel = `[data-arrow="${CSS.escape(picked)}"]`;
    const drop = (ev: PointerEvent) =>
      !(ev.target as Element | null)?.closest?.(sel) && setPicked(undefined);
    document.addEventListener("pointerdown", drop, true);
    return () => document.removeEventListener("pointerdown", drop, true);
  }, [picked]);
  /** Hovering a label (or its list) opens the list; leaving closes it after a beat, unless pinned. */
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hover = {
    open: (key: string) => {
      clearTimeout(timer.current);
      setList((l) => (l?.key === key ? l : { key, pinned: false }));
    },
    close: (key: string) => {
      timer.current = setTimeout(
        () => setList((l) => (l?.key === key && !l.pinned ? undefined : l)),
        200,
      );
    },
  };

  return (
    <div ref={boxRef} className="overflow-x-auto py-1">
      <svg
        viewBox={`0 0 ${g.width} ${g.height}`}
        width={g.width}
        height={g.height}
        className="block"
        role="img"
        aria-label={`chart of ${spec.path}`}
      >
        <defs>
          <marker
            id="sc-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
          </marker>
        </defs>
        {g.edges.map((e) => {
          const key = keyOf(e.from, e.event, e.to);
          const s = stateOf(arrows.get(key) as Arrow);
          return (
            <path
              key={e.id}
              d={curve(e.points)}
              markerEnd="url(#sc-arrow)"
              fill="none"
              className={cn(
                "stroke-border stroke-[1.4]",
                s.taken && "stroke-muted-foreground",
                s.candidate && "stroke-primary [stroke-dasharray:5_4]",
                s.pending && "stroke-primary stroke-[2.4] [stroke-dasharray:none]",
                s.last && "stroke-foreground stroke-[2.2] [stroke-dasharray:none]",
                picked === key &&
                  "stroke-primary stroke-[2.6] [stroke-dasharray:0.1_5] [stroke-linecap:round]",
              )}
            />
          );
        })}
        {g.edges.map((e) => {
          const key = keyOf(e.from, e.event, e.to);
          const a = arrows.get(key) as Arrow;
          const s = stateOf(a);
          const label = arrowLabel(spec, a);
          const top = e.y - e.height;
          const one = a.events.length === 1 ? a.events[0] : undefined;
          const onClick = () => {
            pick(key);
            setList((l) => (l?.key === key && l.pinned ? undefined : { key, pinned: true }));
            // a single event is shown (or released when held); the default entry ("*") is no event
            // to show: it is only released when held (the Start)
            if (one && (one !== "*" || s.pending))
              act(spec.actions?.edge, { event: one, proposal: s.pending });
          };
          const node = (
            // biome-ignore lint/a11y/useSemanticElements: an SVG group cannot be a <button>
            <g
              key={`l${e.id}`}
              role="button"
              tabIndex={0}
              data-arrow={key}
              // no browser focus box around the label: keyboard focus draws the pick's dotted outline on the rect
              className="group cursor-pointer outline-none"
              onClick={onClick}
              onKeyDown={(ev) => ev.key === "Enter" && onClick()}
              onMouseEnter={() => hover.open(key)}
              onMouseLeave={() => hover.close(key)}
            >
              <rect
                x={e.x}
                y={top}
                width={e.width}
                height={e.height}
                rx={9}
                className={cn(
                  "fill-card stroke-border",
                  s.candidate && "stroke-primary [stroke-dasharray:3_2]",
                  s.pending && "fill-primary stroke-primary",
                  s.last && "stroke-foreground",
                  "group-focus-visible:stroke-primary group-focus-visible:stroke-2 group-focus-visible:[stroke-dasharray:1_3]",
                  picked === key && "stroke-primary stroke-2 [stroke-dasharray:1_3]",
                )}
              />
              <text
                x={e.x + e.width / 2}
                y={top + 14}
                textAnchor="middle"
                className={cn(
                  "fill-muted-foreground font-mono text-[11px]",
                  (s.taken || s.last) && "fill-foreground",
                  s.candidate && "fill-primary",
                  s.pending && "fill-primary-foreground font-semibold",
                )}
              >
                {label}
                {s.taken > 1 ? ` ×${s.taken}` : ""}
              </text>
            </g>
          );
          return (
            <Popover.Root
              key={`l${e.id}`}
              open={list?.key === key}
              onOpenChange={(open) => !open && setList(undefined)}
            >
              <Popover.Anchor asChild>{node}</Popover.Anchor>
              <Popover.Portal>
                <Popover.Content
                  data-arrow={key}
                  side="bottom"
                  sideOffset={6}
                  onOpenAutoFocus={(ev) => ev.preventDefault()}
                  // its own label toggles the list: a press or focus there is not "outside"
                  onInteractOutside={(ev) =>
                    (ev.target as Element | null)?.closest?.(`[data-arrow="${CSS.escape(key)}"]`) &&
                    ev.preventDefault()
                  }
                  onMouseEnter={() => hover.open(key)}
                  onMouseLeave={() => hover.close(key)}
                  collisionPadding={8}
                  // never taller than the room Radix measures on the chosen side: the list scrolls
                  className="z-50 max-h-[min(clamp(300px,30vh,450px),var(--radix-popover-content-available-height))] max-w-sm overflow-y-auto overscroll-contain rounded-md border bg-popover p-2 text-popover-foreground text-xs shadow-md"
                >
                  <EventList spec={spec} arrow={a} edges={edges} act={act} />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          );
        })}
        {g.nodes.map((n) => {
          const top = n.y - n.height;
          if (n.key === INITIAL || n.key === FINAL) {
            const cx = n.x + PSEUDO / 2;
            const cy = top + PSEUDO / 2;
            return n.key === INITIAL ? (
              <circle
                key={n.id}
                cx={cx}
                cy={cy}
                r={6}
                className={ends.has(INITIAL) ? "fill-primary" : "fill-muted-foreground"}
              />
            ) : (
              <g key={n.id}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={7}
                  className={cn(
                    "fill-none stroke-[1.5]",
                    ends.has(FINAL) ? "stroke-primary" : "stroke-muted-foreground",
                  )}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={4}
                  className={ends.has(FINAL) ? "fill-primary" : "fill-muted-foreground"}
                />
              </g>
            );
          }
          const st = states.get(n.key) ?? { key: n.key, label: n.key };
          const active = spec.active === n.key;
          const bp = spec.breakpoints?.[n.key];
          return (
            <foreignObject
              key={n.id}
              x={n.x - RING}
              y={top - RING}
              width={n.width + 2 * RING}
              height={n.height + 2 * RING}
            >
              {/* biome-ignore lint/a11y/useKeyWithClickEvents lint/a11y/noStaticElementInteractions: the node is a card; its name is reachable from the tree */}
              <div
                ref={(el) => {
                  if (active) activeRef.current = el;
                  if (spec.focus === n.key) focusRef.current = el;
                }}
                onClick={() => act(spec.actions?.state, { key: n.key })}
                className={cn(
                  "m-2 flex h-[calc(100%-16px)] cursor-pointer flex-col gap-0.5 overflow-hidden rounded-lg border-[1.5px] bg-card px-2 py-1.5 text-[11.5px] text-card-foreground transition-shadow hover:shadow-sm",
                  visited.has(n.key) && "bg-accent",
                  st.actor === "user" && "border-s-4 border-s-emerald-500",
                  st.group && "border-dashed",
                  active && "border-2 border-primary shadow-[0_0_0_3px] shadow-primary/25",
                  ends.has(n.key) && "border-2 border-dotted border-primary",
                  spec.inspected === n.key &&
                    "outline-2 outline-offset-2 outline-dashed outline-foreground",
                )}
              >
                <div className="flex items-center gap-1">
                  {bp && (
                    <BreakpointDot
                      on={bp.on}
                      hit={bp.hit}
                      onToggle={() => act(spec.actions?.breakpoint, { key: n.key })}
                    />
                  )}
                  <span
                    className={cn(
                      "flex-1 truncate text-[12.5px] font-semibold",
                      active && "text-primary",
                    )}
                    title={n.key}
                  >
                    {st.label}
                  </span>
                  {st.actor === "user" && (
                    <Tip text="Waits for the user: a form, a review or a confirmation">
                      <UserRound className="size-3.5 shrink-0 text-emerald-600" />
                    </Tip>
                  )}
                  {st.workers && (
                    <Tip
                      text={`Spawns sub-processes: one ${st.workers.process} worker per item, in parallel`}
                    >
                      <GitFork className="size-3.5 shrink-0 text-muted-foreground" />
                    </Tip>
                  )}
                  {st.isNew && (
                    <Tip text={NEW_TIP}>
                      <Sparkles className="size-3.5 shrink-0 text-primary" />
                    </Tip>
                  )}
                  {st.group ? (
                    <Tip
                      text={`Groups ${st.group} sub-states and has no handler of its own: entering it enters one of them`}
                    >
                      <Layers className="size-3.5 shrink-0 text-muted-foreground" />
                    </Tip>
                  ) : (
                    st.composite && (
                      <span className="font-mono text-[10px] text-muted-foreground">▸</span>
                    )
                  )}
                </div>
                <div className="line-clamp-2 text-muted-foreground">{st.summary}</div>
                <div className="mt-auto flex flex-wrap gap-1">
                  {st.chips?.map((c) => (
                    <span
                      key={c}
                      className="rounded bg-primary/10 px-1 font-mono text-[10.5px] text-primary"
                    >
                      {c}
                    </span>
                  ))}
                  {st.workers && (
                    <Tip text={`Sub-process ${st.workers.process}: open its first worker`}>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          act(spec.actions?.workers, { key: n.key });
                        }}
                        className="inline-flex items-center gap-0.5 rounded bg-foreground px-1 font-mono text-[10.5px] text-background"
                      >
                        <GitFork className="size-3" />
                        {st.workers.total}
                        {st.workers.running ? ` (${st.workers.running} running)` : ""}
                      </button>
                    </Tip>
                  )}
                </div>
              </div>
            </foreignObject>
          );
        })}
      </svg>
    </div>
  );
}

/** The events of one arrow, each with its condition; clicking one shows it in the events panel, or
 *  releases it when it is the held event. */
function EventList({
  spec,
  arrow,
  edges,
  act,
}: {
  spec: StateChartSpec;
  arrow: Arrow;
  edges: NonNullable<StateChartSpec["edges"]>;
  act: Act;
}) {
  const name = (key: string, end: string) =>
    key ? (spec.states.find((s) => s.key === key)?.label ?? key) : end;
  return (
    <div className="flex flex-col gap-1">
      <div className="sticky top-0 -mt-2 bg-popover pt-2 pb-1 font-semibold">
        {arrow.events.length === 1 ? "1 event" : `${arrow.events.length} events`}:{" "}
        {name(arrow.from, "start")} → {name(arrow.to, "end")}
      </div>
      {arrow.events.map((event) => {
        const s = edges[keyOf(arrow.from, event, arrow.to)] ?? {};
        return (
          <button
            key={event}
            type="button"
            // the default entry is no event to show: it is only released when held (the Start)
            onClick={() =>
              (event !== "*" || s.pending) &&
              act(spec.actions?.edge, { event, proposal: s.pending })
            }
            className={cn(
              "flex flex-col items-start rounded px-1.5 py-1 text-start hover:bg-accent",
              s.pending && "bg-primary/10",
            )}
          >
            <span
              className={cn(
                "font-mono",
                s.candidate && "text-primary",
                (s.taken || s.last) && "font-semibold",
              )}
            >
              {event === "*" ? "* (default entry)" : (spec.eventLabels[event] ?? event)}
              {s.taken ? ` ×${s.taken}` : ""}
              {s.pending ? " — held: click to release" : ""}
            </span>
            <span className="text-muted-foreground">
              {event === "*"
                ? "entered by default: on any event that enters no other sub-state"
                : (s.condition ?? "no condition recorded")}
            </span>
          </button>
        );
      })}
    </div>
  );
}
