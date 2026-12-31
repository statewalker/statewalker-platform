// An answer as a chart, the page's own (`Chart`): along its first column, which a query puts first.

import type { ChartKind, ChartSpec } from "@statewalker/core.sdk/a2ui";
import { Chart } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useMemo } from "react";
import type { SqlAnswer } from "../src/api.js";

export const KINDS = ["auto", "bar", "line", "area", "dot"] as const;
/** What a chart has room for. */
const ROWS = 5000;
const SERIES = 8;

/** `answer` as rows to draw: the first column along, and the columns of numbers beside it; or, when a
 * text stands second and one column of numbers after it, a series for each of its values. */
export function chartOf(answer: SqlAnswer, kind: string): ChartSpec {
  const names = answer.columns.map((c) => c.name);
  const rows = answer.rows
    .slice(0, ROWS)
    .map((row) => Object.fromEntries(names.map((name, i) => [name, row[i]])));
  const [x, ...others] = answer.columns;
  const numbers = others.filter((c) => c.type === "number").map((c) => c.name);
  const [second] = others;
  const by =
    second?.type === "text" && numbers.length === 1
      ? new Set(answer.rows.map((r) => r[1])).size <= SERIES
      : false;
  return {
    rows,
    ...(kind !== "auto" && { kind: kind as ChartKind }),
    ...(x && numbers.length && { x: x.name, y: numbers.slice(0, SERIES) }),
    ...(by && second && { by: second.name }),
  };
}

export function AnswerChart(p: ComponentProps & { answer: SqlAnswer; kind: string }) {
  const { answer, kind, ...props } = p;
  const spec = useMemo(() => chartOf(answer, kind), [answer, kind]);
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <Chart {...props} props={{ spec }} />
    </div>
  );
}
