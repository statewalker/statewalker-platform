// The rows of an answer: a table of which only the rows in sight are drawn.

import { cn } from "@statewalker/core.ui.view-shadcn";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef } from "react";
import type { SqlAnswer } from "../src/api.js";
import { fileColumn } from "./source.js";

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

export function Rows({
  answer,
  label,
  onSource,
}: {
  answer: SqlAnswer;
  label: string;
  /** Opens what the value of column `i` in `row` was read from: a click on its file, or two on a value. */
  onSource?: ((row: readonly unknown[], i: number) => void) | undefined;
}) {
  const { columns, rows } = answer;
  const box = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => box.current,
    estimateSize: () => HEIGHT,
    overscan: 12,
  });
  const grid = useMemo(() => {
    const widths = columns.map((c, i) => widthOf(rows, i, c.name));
    return {
      // what is left over goes to the wide ones: a column of short values takes no room from them
      gridTemplateColumns: widths.map((w) => `minmax(0, ${w}fr)`).join(" "),
      minWidth: `${widths.reduce((sum, w) => sum + w, 0)}ch`,
    };
  }, [columns, rows]);
  const file = onSource ? fileColumn(columns) : -1;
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
      <div style={{ minWidth: grid.minWidth }}>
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
                  {...(file >= 0 && {
                    onDoubleClick: () => rows[index] && onSource?.(rows[index], i),
                  })}
                  className={cn(
                    "truncate px-2 py-1",
                    numbers[i] && "text-end tabular-nums",
                    value === null && "text-muted-foreground italic",
                  )}
                >
                  {i === file && typeof value === "string" ? (
                    <button
                      type="button"
                      className="max-w-full truncate underline underline-offset-2 hover:text-primary"
                      onClick={() => rows[index] && onSource?.(rows[index], i)}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      {value}
                    </button>
                  ) : (
                    textOf(value)
                  )}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
