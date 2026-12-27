// A chart's drawing, by Observable Plot, which the notes' cells draw with too: a module of its own,
// loaded with the first chart. Marks are thin and wear the series' colour, texts the page's own.

import * as Plot from "@observablehq/plot";
import type { ChartData } from "@statewalker/core.sdk/a2ui";
import { colorOf, type formats } from "./chart-format.js";
import { dateTicks, numberTicks, roundedAxis } from "./chart-ticks.js";

/** A place the reader can point at: all that is there. */
export interface Stop {
  /** Its middle in the drawing, in pixels. */
  x: number;
  y: number;
  /** Its index in `xs`. */
  at: number;
  shown: { series: number; value: number; x: number; y: number }[];
}

export interface Drawing {
  svg: SVGSVGElement | HTMLElement;
  height: number;
  /** Bars lie: the stops follow each other downwards. */
  lying: boolean;
  /** Where the marks are, between the axes. */
  frame: { left: number; right: number; top: number; bottom: number };
  stops: Stop[];
}

/** The shapes of the series' dots, in the order of the names over them (chart.tsx). */
const DOTS = ["circle", "square", "triangle", "diamond"] as const;

const THICKEST = 24;
const GAP = 2;
const PADDING = 0.2;
/** About a letter's width and a label's at 12 px. */
const LETTER = 6.6;

/** Where the bars of a group stand in a band of `band` px: each at most `THICKEST`, a gap between. */
function barsIn(band: number, count: number) {
  // many thin bars stand closer, and never out of their band
  const gap = Math.min(GAP, band / count / 4);
  const thick = Math.min(THICKEST, (band - gap * (count - 1)) / count);
  const start = (band - thick * count - gap * (count - 1)) / 2;
  return (i: number) => {
    const before = start + i * (thick + gap);
    return { before, after: band - before - thick, middle: before + thick / 2 };
  };
}

export function draw(
  data: ChartData,
  { width, format }: { width: number; format: ReturnType<typeof formats> },
): Drawing {
  const { kind, stack, type, xs, values, series } = data;
  const indexes = xs.map((_, i) => i);
  // bars stand for each value, however far apart
  const bands = kind === "bar" || type === "text";
  // dots of one name stand at one place, that of the first
  const firsts = new Map<number | string, number>();
  for (const i of indexes) if (!firsts.has(xs[i] as string)) firsts.set(xs[i] as string, i);
  const places = [...firsts.values()];
  const labels = xs.map(format.along);
  const longest = Math.max(...labels.map((l) => l.length)) * LETTER;
  const lying = kind === "bar" && type === "text" && xs.length <= 30 && longest > width / xs.length;

  // the side of zero each value of a stack is on: with none there, that of the last one
  const sides = values.map((of) => {
    let side = (of.find((v) => v) ?? 0) < 0 ? 1 : 0;
    return indexes.map((i) => {
      if (of[i]) side = (of[i] as number) < 0 ? 1 : 0;
      return side;
    });
  });
  // where each series begins and ends at each place, for what stands on another
  const spans = values.map((): [number, number][] => []);
  for (const i of indexes) {
    const ends = [0, 0];
    values.forEach((of, s) => {
      const value = of[i] ?? 0;
      const side = sides[s]?.[i] ?? 0;
      const from = stack ? (ends[side] as number) : 0;
      ends[side] = from + value;
      (spans[s] as [number, number][])[i] = [from, from + value];
    });
  }

  // from zero where a length tells the value; one by one, for a call takes no hundred thousand numbers
  const lengths = kind === "bar" || kind === "area";
  let [least, most] = lengths ? [0, 0] : [Infinity, -Infinity];
  values.forEach((of, s) => {
    for (const i of indexes) {
      const v = lengths ? spans[s]?.[i]?.[1] : of[i];
      if (v !== undefined) [least, most] = [Math.min(least, v), Math.max(most, v)];
    }
  });
  const standing = roundedAxis(least, most, 5);
  const told = format.axis(standing.ticks);
  const digits = Math.max(...standing.ticks.map((v) => told(v).length)) * LETTER;

  const perBand = (stack ? 1 : series.length) * (THICKEST + GAP) * 1.3;
  const height = lying ? 48 + xs.length * Math.max(28, Math.min(80, perBand)) : 260;
  const frame = {
    left: lying ? Math.min(longest + 14, width * 0.4) : digits + 16,
    right: width - (lying ? digits / 2 + 12 : 16),
    top: data.y && !lying ? 28 : 12,
    bottom: height - 40,
  };
  const inner = lying ? frame.bottom - frame.top : frame.right - frame.left;
  const band = (inner / (xs.length + PADDING)) * (1 - PADDING);
  const place = barsIn(band, stack ? 1 : series.length);

  const every = Math.ceil((places.length * Math.min(longest + 12, 96)) / inner);
  const fits = Math.floor((bands ? inner / Math.min(places.length, 12) : 96) / LETTER);
  const cut = (text: string, letters: number) =>
    text.length > letters ? `${text.slice(0, Math.max(1, letters - 1))}…` : text;
  const along = bands
    ? {
        type: kind === "bar" ? ("band" as const) : ("point" as const),
        domain: places,
        round: false,
        ...(kind === "bar" ? { padding: PADDING } : {}),
      }
    : { type: type === "date" ? ("utc" as const) : ("linear" as const) };
  const alongTicks = () => {
    if (bands) {
      const ticks = lying ? places : places.filter((_, n) => n % every === 0);
      const letters = lying ? Math.floor(frame.left / LETTER) - 1 : Math.max(fits, 10);
      const dates = format.dates(type === "date" ? (xs as number[]) : [], format.unit);
      const label = (i: number) =>
        type === "date" ? dates(xs[i] as number) : cut(labels[i] ?? "", letters);
      return { ticks, tickFormat: label };
    }
    const all = xs as number[];
    let [from, to] = [Infinity, -Infinity];
    for (const v of all) [from, to] = [Math.min(from, v), Math.max(to, v)];
    if (type === "number") {
      const ticks = numberTicks(from, to, inner / 60, all.every(Number.isInteger));
      return { ticks, tickFormat: format.along };
    }
    const { ticks, unit } = dateTicks(from, to, inner / 76, format.unit);
    const label = format.dates(ticks, unit);
    return { ticks, tickFormat: (v: number | Date) => label(Number(v)) };
  };
  const across = lying
    ? roundedAxis(least, most, Math.max(2, (width - frame.left) / 80))
    : standing;
  const acrossTicks = { ticks: across.ticks, tickFormat: format.axis(across.ticks) };
  const at = (i: number) =>
    bands ? firsts.get(xs[i] as string) : type === "date" ? new Date(xs[i] as number) : xs[i];

  const marks: Plot.Markish[] = [];
  const line = { ticks: acrossTicks.ticks, stroke: "var(--border)", strokeOpacity: 1 };
  const axis = { tickSize: 0, color: "currentColor" };
  const zero = { stroke: "var(--muted-foreground)", strokeOpacity: 0.6 };
  marks.push(
    lying ? Plot.gridX({ ...line }) : Plot.gridY({ ...line }),
    Plot.axisX({
      ...axis,
      ...((lying ? acrossTicks : alongTicks()) as object),
      label: (lying ? data.y : data.x) || null,
      labelAnchor: "center",
      labelArrow: "none",
    }),
    Plot.axisY({
      ...axis,
      ...((lying ? alongTicks() : acrossTicks) as object),
      label: lying ? null : data.y || null,
      labelArrow: "none",
    }),
  );
  if (kind === "bar" || kind === "area" || least < 0)
    marks.push(lying ? Plot.ruleX([0], zero) : Plot.ruleY([0], zero));

  values.forEach((of, s) => {
    const given = indexes.filter((i) => of[i] !== undefined);
    const color = colorOf(s);
    const start = (i: number) => spans[s]?.[i]?.[0] ?? 0;
    const end = (i: number) => spans[s]?.[i]?.[1] ?? 0;
    if (kind === "bar") {
      const { before, after } = place(stack ? 0 : s);
      // rounded where the value is: Plot's corners go by the page, the first being the left and top
      for (const less of [false, true]) {
        const bars = given.filter((i) => end(i) < start(i) === less);
        const round = stack
          ? {}
          : lying
            ? { [less ? "rx1" : "rx2"]: 4 }
            : { [less ? "ry2" : "ry1"]: 4 };
        const gap = stack ? 1 : 0;
        marks.push(
          lying
            ? Plot.barX(bars, {
                y: at,
                x1: start,
                x2: end,
                fill: color,
                insetTop: before,
                insetBottom: after,
                insetLeft: gap,
                insetRight: gap,
                ...round,
              })
            : Plot.barY(bars, {
                x: at,
                y1: start,
                y2: end,
                fill: color,
                insetLeft: before,
                insetRight: after,
                insetTop: gap,
                insetBottom: gap,
                ...round,
              }),
        );
      }
    } else if (kind === "dot")
      marks.push(
        Plot.dot(given, {
          x: at,
          y: (i: number) => of[i],
          fill: color,
          r: 4.5,
          stroke: "var(--background)",
          strokeWidth: 1.5,
          // a shape too: dots of any two series may lie side by side
          symbol: DOTS[s % DOTS.length],
        }),
      );
    else {
      const all = stack ? indexes : given;
      if (kind === "area")
        marks.push(Plot.areaY(all, { x: at, y1: start, y2: end, fill: color, fillOpacity: 0.18 }));
      const y = kind === "area" ? end : (i: number) => of[i];
      marks.push(
        Plot.lineY(all, { x: at, y, stroke: color, strokeWidth: 2, strokeLinejoin: "round" }),
      );
      if (all.length === 1) marks.push(Plot.dot(all, { x: at, y, fill: color, r: 4 }));
    }
  });

  const svg = Plot.plot({
    width,
    height,
    marginLeft: frame.left,
    marginRight: width - frame.right,
    marginTop: frame.top,
    marginBottom: height - frame.bottom,
    style: { background: "none", fontSize: "12px", fontFamily: "inherit", overflow: "visible" },
    x: (lying ? { domain: across.domain } : along) as Plot.ScaleOptions,
    y: (lying ? along : { domain: across.domain }) as Plot.ScaleOptions,
    marks,
  });

  const px = svg.scale("x");
  const py = svg.scale("y");
  const middle = (scale: typeof px, i: number) =>
    Number(scale?.apply(at(i))) + (scale?.bandwidth ?? 0) / 2;
  const stops = indexes.map((i): Stop => {
    const shown = values.flatMap((of, s) => {
      const value = of[i];
      if (value === undefined) return [];
      const end = kind === "bar" || kind === "area" ? (spans[s]?.[i]?.[1] ?? value) : value;
      const side = kind === "bar" && !stack ? place(s).middle - band / 2 : 0;
      const main = middle(lying ? py : px, i) + side;
      const cross = Number((lying ? px : py)?.apply(end));
      return [{ series: s, value, x: lying ? cross : main, y: lying ? main : cross }];
    });
    const main = middle(lying ? py : px, i);
    const [first] = shown;
    return lying
      ? { at: i, x: (frame.left + frame.right) / 2, y: main, shown }
      : { at: i, x: main, y: kind === "dot" ? (first?.y ?? 0) : frame.top, shown };
  });
  return { svg, height, lying, frame, stops };
}
