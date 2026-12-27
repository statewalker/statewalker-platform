// A chart of rows (A2UI `Chart`, `chart()` of core.sdk's `./a2ui`): its title, the series' names,
// the drawing (./chart-plot.ts), what stands where the reader points or steps to with the arrows,
// and the same rows as a table. Rows that hold nothing to draw are that table.

import { type ChartData, type ChartSpec, chartData } from "@statewalker/core.sdk/a2ui";
import { Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type PointerEvent, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { colorOf, formats } from "./chart-format.js";
import type { Drawing, Stop } from "./chart-plot.js";
import { Value } from "./result-view.js";
import { PageTexts, useT } from "./workbench.js";

type Plotter = typeof import("./chart-plot.js");

/** What a series looks like, beside its name: as its marks do. */
const KEYS = {
  line: ["h-0.5 w-3 rounded-full"],
  bar: ["size-2.5 rounded-[3px]"],
  area: ["size-2.5 rounded-[3px]"],
  dot: [
    "size-2.5 rounded-full",
    "size-2.5",
    "size-2.5 [clip-path:polygon(50%_0,100%_100%,0_100%)]",
    "size-2 rotate-45",
  ],
};
const keyOf = (kind: keyof typeof KEYS, series: number) =>
  KEYS[kind][series % KEYS[kind].length] as string;

/** The width of an element, as it changes. */
function useWidth() {
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!element.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  return [element, width] as const;
}

/** What stands at a place: its values, each with its series. */
function Told({
  stop,
  data,
  drawing,
  width,
  format,
}: {
  stop: Stop;
  data: ChartData;
  drawing: Drawing;
  width: number;
  format: ReturnType<typeof formats>;
}) {
  const right = stop.x > width / 2;
  const top = drawing.lying ? stop.y : data.kind === "dot" ? stop.y : drawing.frame.top;
  return (
    <>
      {data.kind === "line" || data.kind === "area" ? (
        <div
          className="pointer-events-none absolute w-px bg-muted-foreground/50"
          style={{
            insetInlineStart: stop.x,
            top: drawing.frame.top,
            height: drawing.frame.bottom - drawing.frame.top,
          }}
        />
      ) : null}
      {data.kind === "bar"
        ? null
        : stop.shown.map((s) => (
            <div
              key={s.series}
              className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background"
              style={{ insetInlineStart: s.x, top: s.y, background: colorOf(s.series) }}
            />
          ))}
      <div
        className="pointer-events-none absolute z-10 max-w-60 rounded-md border bg-popover px-2.5 py-1.5 text-popover-foreground text-xs shadow-md"
        style={{
          top,
          ...(right ? { insetInlineEnd: width - stop.x + 10 } : { insetInlineStart: stop.x + 10 }),
        }}
      >
        <div className="truncate text-muted-foreground">
          {format.along(data.xs[stop.at] as number)}
        </div>
        {stop.shown.map((s) => (
          <div key={s.series} className="flex items-center gap-1.5">
            <span
              className="h-0.5 w-3 shrink-0 rounded-full"
              style={{ background: colorOf(s.series) }}
            />
            <strong className="font-semibold tabular-nums">{format.value(s.value)}</strong>
            <span className="truncate text-muted-foreground">{data.series[s.series]}</span>
          </div>
        ))}
      </div>
    </>
  );
}

function Drawn({ data, label, onFail }: { data: ChartData; label: string; onFail: () => void }) {
  const { locale } = useContext(PageTexts);
  const t = useT();
  const [element, width] = useWidth();
  const place = useRef<HTMLDivElement>(null);
  const failed = useRef(onFail);
  const [plotter, setPlotter] = useState<Plotter>();
  const [told, setTold] = useState<number>();
  useEffect(() => {
    let here = true;
    import("./chart-plot.js").then(
      (m) => here && setPlotter(m),
      () => here && failed.current(),
    );
    return () => {
      here = false;
    };
  }, []);
  const format = useMemo(() => formats(data, locale), [data, locale]);
  const drawing = useMemo(
    () => (plotter && width > 0 ? plotter.draw(data, { width, format }) : undefined),
    [plotter, data, width, format],
  );
  useEffect(() => {
    if (drawing) place.current?.replaceChildren(drawing.svg);
  }, [drawing]);
  const point = (e: PointerEvent<HTMLDivElement>) => {
    if (!drawing) return;
    const box = e.currentTarget.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    const far = (s: Stop) =>
      drawing.lying
        ? Math.abs(s.y - y)
        : data.kind === "dot"
          ? Math.hypot(s.x - x, s.y - y)
          : Math.abs(s.x - x);
    const nearest = drawing.stops.reduce((a, b) => (far(b) < far(a) ? b : a));
    setTold(data.kind === "dot" && far(nearest) > 40 ? undefined : nearest.at);
  };
  const stop = told === undefined ? undefined : drawing?.stops[told];
  const said =
    stop &&
    [
      format.along(data.xs[stop.at] as number),
      ...stop.shown.map((s) => `${data.series[s.series]}: ${format.value(s.value)}`),
    ].join(", ");
  return (
    // a time line and its numbers run from the left in every language
    <div ref={element} dir="ltr" className="w-full min-w-0">
      {/* biome-ignore lint/a11y/useSemanticElements: a drawing the arrows step through */}
      <div
        role="slider"
        aria-roledescription={t("chart.chart", "Chart")}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={data.xs.length - 1}
        aria-valuenow={told ?? 0}
        aria-valuetext={said ?? ""}
        tabIndex={0}
        className="relative rounded-sm text-muted-foreground outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
        style={{ minHeight: drawing?.height ?? 260 }}
        onPointerMove={point}
        onPointerDown={point}
        // a finger that is lifted leaves too: what it touched stays told
        onPointerLeave={(e) => e.pointerType !== "touch" && setTold(undefined)}
        onBlur={() => setTold(undefined)}
        onKeyDown={(e) => {
          const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (e.key === "Escape") return setTold(undefined);
          if (!step) return;
          e.preventDefault();
          const last = data.xs.length - 1;
          setTold((now) =>
            now === undefined ? (step > 0 ? 0 : last) : Math.min(last, Math.max(0, now + step)),
          );
        }}
      >
        <div ref={place} aria-hidden="true" />
        {stop && drawing ? <Told {...{ stop, data, drawing, width, format }} /> : null}
      </div>
    </div>
  );
}

export function Chart({ props }: ComponentProps) {
  const t = useT();
  const id = useId();
  const spec = props.spec as ChartSpec | undefined;
  const data = useMemo(() => {
    const read = spec && chartData(spec);
    return read && !("problem" in read) ? read : undefined;
  }, [spec]);
  const [table, setTable] = useState(false);
  // the drawing can't be loaded: the table can be read
  const [broken, setBroken] = useState(false);
  const [rows, setRows] = useState(50);
  if (!spec) return null;
  const asTable = !data || table || broken;
  const label =
    spec.title || [data?.y || data?.series.join(", "), data?.x].filter(Boolean).join(", ");
  const other = asTable ? t("chart.chart", "Chart") : t("chart.table", "Table");
  return (
    <figure className="flex w-full min-w-0 flex-col gap-2" aria-labelledby={id} data-chart>
      <figcaption className="flex min-h-6 items-center gap-1 pe-7">
        <span
          id={id}
          className={spec.title ? "min-w-0 flex-1 truncate font-medium text-sm" : "sr-only"}
        >
          {label}
        </span>
        {data && !broken ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title={other}
            aria-label={other}
            className="ms-auto size-6 text-muted-foreground"
            onClick={() => setTable(!table)}
          >
            <Icon name={asTable ? "chart-column" : "table"} className="size-3.5" />
          </Button>
        ) : null}
      </figcaption>
      {data && !asTable ? (
        <>
          {data.series.length > 1 ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
              {data.series.map((name, s) => (
                <li key={name} className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={cn("shrink-0", keyOf(data.kind, s))}
                    style={{ background: colorOf(s) }}
                  />
                  <span className="truncate">{name}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <Drawn data={data} label={label} onFail={() => setBroken(true)} />
        </>
      ) : (
        <div className="text-sm">
          <Value
            value={spec.rows}
            rows={rows}
            columns={Number.POSITIVE_INFINITY}
            onMore={() => setRows(rows + 500)}
          />
        </div>
      )}
    </figure>
  );
}
