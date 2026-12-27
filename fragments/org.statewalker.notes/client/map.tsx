// The map of links: the note worked in at the centre, the notes linked with it around it, and those
// linked with them further out. A note opens with a click, or with Enter; the arrows go from one to
// the next.

import { openFile, useWorkedFile } from "@statewalker/core.shell.browser";
import { cn } from "@statewalker/core.ui.view-shadcn";
import { isNote } from "@statewalker/system.files/addresses";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { type NoteMap as Links, MapLinks } from "../src/api.js";
import { nameAt, type PanelProps, Said, useAsked, usePanel } from "./panel.js";

export interface Spot {
  x: number;
  y: number;
  /** Which way it is from the centre, in radians. */
  angle: number;
}

/** The least distance between two circles, and room for the names of a small map's. */
const RING = 80;
const APART = 24;
const WORDS = 84;
/** More places around the centre than this: the names are written outwards, not to overlap. */
const FEW = 10;
const MARGIN = 56;

/** Where each note of `map` is drawn: on a circle for each step from the centre, those of the outer
 * one beyond the note they are linked with, each with as much room as is beyond it. */
export function layOut({ notes, links }: Pick<Links, "notes" | "links">) {
  const beyond = new Map<number, number[]>();
  const placed = new Set<number>();
  for (const [i, { steps }] of notes.entries()) if (steps === 1) beyond.set(i, []);
  for (const { from, to } of links) {
    const [a, b] = (notes[from]?.steps ?? 0) < (notes[to]?.steps ?? 0) ? [from, to] : [to, from];
    if (notes[a]?.steps !== 1 || notes[b]?.steps !== 2 || placed.has(b)) continue;
    placed.add(b);
    beyond.get(a)?.push(b);
  }
  const room = [...beyond.values()].reduce((n, its) => n + Math.max(1, its.length), 0);
  const few = room <= FEW;
  const ring = Math.max(RING, (room * (few ? WORDS : APART)) / (2 * Math.PI), few ? 0 : 2 * WORDS);
  const spots: Spot[] = notes.map(() => ({ x: 0, y: 0, angle: 0 }));
  const put = (i: number, steps: number, at: number) => {
    const angle = (2 * Math.PI * at) / Math.max(1, room) - Math.PI / 2;
    const r = steps * ring;
    spots[i] = { x: r * Math.cos(angle), y: r * Math.sin(angle), angle };
  };
  let at = 0;
  for (const [i, its] of beyond) {
    const wide = Math.max(1, its.length);
    put(i, 1, at + (wide - 1) / 2);
    for (const [n, far] of its.entries()) put(far, 2, at + n);
    at += wide;
  }
  const reach = ring * (placed.size ? 2 : 1) + (few ? MARGIN : 2 * WORDS);
  return { spots, few, size: 2 * reach };
}

const MAX_NAME = 16;
const short = (name: string) => {
  const letters = [...name];
  return letters.length > MAX_NAME ? `${letters.slice(0, MAX_NAME - 1).join("")}…` : name;
};

export const NoteMap = (props: ComponentProps) => <MapOf {...props} file={useWorkedFile()} />;

/** The map around `file`: the note worked in. */
export function MapOf(props: PanelProps) {
  const { rev, t } = usePanel(props);
  const uri = props.file && isNote(props.file) ? props.file : undefined;
  const { value, error } = useAsked<Links>(MapLinks, uri ? { uri } : undefined, rev);
  if (!uri) return <Said>{t("map.none")}</Said>;
  if (error) return <Said>{error}</Said>;
  if (!value) return null;
  if (value.notes.length < 2) return <Said>{t("map.alone")}</Said>;
  return (
    <div className="flex h-full min-h-0 flex-col gap-1">
      <Drawn key={uri} map={value} label={t("map.label")} />
      {value.more ? <Said>{t("links.more")}</Said> : null}
    </div>
  );
}

function Drawn({ map, label }: { map: Links; label: string }) {
  const { spots, few, size } = useMemo(() => layOut(map), [map]);
  const frame = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(1);
  const [over, setOver] = useState<number>();
  const at = current < spots.length ? current : 1;
  // the note is in the middle of what is seen of a large map, also once its tab is shown
  useEffect(() => {
    const el = frame.current;
    if (!el || !size) return;
    const seen = new ResizeObserver(() => {
      // its reader moved it: it stays there
      if (el.scrollLeft || el.scrollTop) return;
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [size]);
  const onKeyDown = (e: KeyboardEvent<SVGGElement>, i: number) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (e.key === "Enter" || e.key === " ") void openFile(map.notes[i]?.uri ?? "");
    else if (by) {
      const others = spots.length - 1;
      const next = ((i - 1 + by + others) % others) + 1;
      setCurrent(next);
      frame.current?.querySelector<SVGGElement>(`[data-note="${next}"]`)?.focus();
    } else return;
    e.preventDefault();
  };
  return (
    <div ref={frame} className="flex min-h-0 flex-1 overflow-auto" dir="ltr">
      <svg
        viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
        width={size}
        height={size}
        className="m-auto shrink-0 text-xs"
        role="group"
        aria-label={label}
      >
        {map.links.map(({ from, to }) => {
          const [a, b] = [spots[from], spots[to]];
          return a && b ? (
            <line
              key={`${from} ${to}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              className={cn(
                "stroke-border",
                (over === from || over === to) && "stroke-muted-foreground",
              )}
            />
          ) : null;
        })}
        {map.notes.map(({ uri, steps }, i) => {
          const { x, y, angle } = spots[i] ?? { x: 0, y: 0, angle: 0 };
          const name = nameAt(uri);
          const left = Math.cos(angle) < 0;
          const turned = !few && steps > 0;
          const words = (
            <>
              <title>{name}</title>
              <circle
                r={steps === 0 ? 7 : steps === 1 ? 5 : 4}
                className={cn(
                  steps === 0
                    ? "fill-primary"
                    : steps === 1
                      ? "fill-muted-foreground"
                      : "fill-muted-foreground/60",
                  "group-hover:fill-primary group-focus-visible:fill-primary",
                )}
              />
              <text
                {...(turned
                  ? {
                      transform: `rotate(${(angle * 180) / Math.PI + (left ? 180 : 0)})`,
                      x: left ? -10 : 10,
                      dy: "0.35em",
                      textAnchor: left ? "end" : "start",
                    }
                  : { y: 20, textAnchor: "middle" })}
                // over the lines that cross it
                paintOrder="stroke"
                strokeWidth={4}
                className={cn(
                  "stroke-background",
                  steps === 0 ? "fill-foreground font-medium" : "fill-muted-foreground",
                  "group-hover:fill-foreground group-focus-visible:fill-foreground group-focus-visible:underline",
                )}
              >
                {short(name)}
              </text>
            </>
          );
          return steps === 0 ? (
            <g key={uri}>{words}</g>
          ) : (
            // biome-ignore lint/a11y/useSemanticElements: a link drawn in a picture
            <g
              key={uri}
              role="link"
              aria-label={name}
              data-note={i}
              tabIndex={i === at ? 0 : -1}
              transform={`translate(${x} ${y})`}
              className="group cursor-pointer outline-none"
              onClick={() => void openFile(uri)}
              onKeyDown={(e) => onKeyDown(e, i)}
              onFocus={() => setCurrent(i)}
              onPointerEnter={() => setOver(i)}
              onPointerLeave={() => setOver(undefined)}
            >
              <circle r={12} className="fill-transparent" />
              {words}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
