// The rows of an answer: a table of which only the rows in sight are drawn.

import { cn } from "@statewalker/core.ui.view-shadcn";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef } from "react";
import type { SqlAnswer } from "../src/api.js";

/** The height of a row (px). */
export const HEIGHT = 26;

const textOf = (value: unknown) =>
  value === null || value === undefined
    ? "NULL"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

/** A column as wide as what its first rows hold, within limits. */
const widthOf = (rows: unknown[][], i: number, name: string) =>
  Math.min(
    44,
    Math.max(5, name.length + 1, ...rows.slice(0, 200).map((r) => textOf(r[i]).length)),
  ) + 2;

export function Rows({ answer, label }: { answer: SqlAnswer; label: string }) {
  const { columns, rows } = answer;
  const box = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => box.current,
    estimateSize: () => HEIGHT,
    overscan: 12,
  });
  const template = useMemo(
    () => columns.map((c, i) => `minmax(${widthOf(rows, i, c.name)}ch, 1fr)`).join(" "),
    [columns, rows],
  );
  const grid = { gridTemplateColumns: template };
  const numbers = columns.map((c) => c.type === "number");
  return (
    // biome-ignore lint/a11y/useSemanticElements: a table's rows can't be placed one by one
    <div
      ref={box}
      role="table"
      aria-label={label}
      aria-rowcount={rows.length + 1}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolled with the keys
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto font-mono text-xs"
    >
      <div className="min-w-max">
        {/* biome-ignore lint/a11y/useSemanticElements: as above */}
        {/* biome-ignore lint/a11y/useFocusableInteractive: as above */}
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid border-b bg-background"
          style={grid}
        >
          {columns.map((c, i) => (
            // biome-ignore lint/a11y/useSemanticElements: as above
            // biome-ignore lint/a11y/useFocusableInteractive: as above
            <span
              key={i}
              role="columnheader"
              title={`${c.name}: ${c.type}`}
              className={cn("truncate px-2 py-1 font-medium", numbers[i] && "text-end")}
            >
              {c.name}
            </span>
          ))}
        </div>
        <div className="relative" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map(({ index, start }) => (
            // biome-ignore lint/a11y/useSemanticElements: as above
            // biome-ignore lint/a11y/useFocusableInteractive: as above
            <div
              key={index}
              role="row"
              aria-rowindex={index + 2}
              className="absolute inset-x-0 grid border-b border-border/50 hover:bg-accent/50"
              style={{ ...grid, height: HEIGHT, transform: `translateY(${start}px)` }}
            >
              {rows[index]?.map((value, i) => (
                // biome-ignore lint/a11y/useSemanticElements: as above
                <span
                  key={i}
                  role="cell"
                  title={textOf(value)}
                  className={cn(
                    "truncate px-2 py-1",
                    numbers[i] && "text-end tabular-nums",
                    value === null && "text-muted-foreground italic",
                  )}
                >
                  {textOf(value)}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
