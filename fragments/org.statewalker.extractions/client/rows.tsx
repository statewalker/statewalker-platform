// The table itself: of its rows, only those in sight are drawn. Each kind of cell without a value has
// words of its own, so that "the document does not say it" is no "it was not read".

import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef } from "react";
import type { Field, GridFile, Value } from "../src/api.js";
import { type Cell, cellOf, type Line, linesOf, problemOf } from "./cells.js";
import type { Say } from "./panel.js";

/** The height of a row (px): two lines of text. */
export const HEIGHT = 48;

const WIDTHS: Record<Field["type"], string> = {
  text: "17rem",
  choice: "10rem",
  integer: "8rem",
  decimal: "10rem",
  boolean: "8rem",
  date: "8rem",
  datetime: "11rem",
};
const isNumber = ({ type, list }: Field) => (type === "integer" || type === "decimal") && !list;

export function Rows(p: {
  fields: readonly Field[];
  files: readonly GridFile[];
  /** A file may have several rows, or none. */
  each: boolean;
  label: string;
  say: Say;
  /** The last of the files that were read is in sight. */
  onEnd?: () => void;
  onPlace(file: GridFile, quote?: string): void;
  /** Absent for who may not change the definition. */
  onEdit?: (field: Field) => void;
  onMove?: (column: string, at: number) => void;
  onRemove?: (column: string) => void;
}) {
  const { fields, files, say, each } = p;
  const box = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => linesOf(files), [files]);
  const virtual = useVirtualizer({
    count: lines.length,
    getScrollElement: () => box.current,
    estimateSize: () => HEIGHT,
    overscan: 8,
  });
  const items = virtual.getVirtualItems();
  const last = items.at(-1)?.index ?? 0;
  const end = useRef(p.onEnd);
  end.current = p.onEnd;
  const more = !!p.onEnd;
  useEffect(() => {
    if (more && last >= lines.length - 1) end.current?.();
  }, [more, last, lines.length]);
  // the last one takes the room that is left
  const widths = fields.map(({ type }, i) =>
    i === fields.length - 1 ? `minmax(${WIDTHS[type]}, 1fr)` : WIDTHS[type],
  );
  const grid = { gridTemplateColumns: ["min(13rem, 40vw)", ...widths].join(" ") };
  // the file's name stays in sight, but on a phone, where it would leave no room
  const first = "sm:sticky sm:start-0 sm:z-[1] bg-background border-e";
  return (
    // biome-ignore lint/a11y/useSemanticElements: a table's rows can't be placed one by one
    <div
      ref={box}
      role="table"
      aria-label={p.label}
      aria-rowcount={lines.length + 1}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolled with the keys
      tabIndex={0}
      className="min-h-0 flex-1 overflow-auto"
    >
      <div className="w-max min-w-full">
        {/* biome-ignore lint/a11y/useSemanticElements: as above */}
        {/* biome-ignore lint/a11y/useFocusableInteractive: as above */}
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid border-b bg-background"
          style={grid}
        >
          <Head className={cn(first, "sm:z-[2]")}>{say("grid.file")}</Head>
          {fields.map((field, i) => (
            <Head key={field.name}>
              <Column {...p} field={field} at={i} last={fields.length - 1} />
            </Head>
          ))}
        </div>
        <div className="relative" style={{ height: virtual.getTotalSize() }}>
          {items.map(({ index, start }) => {
            const line = lines[index] as Line;
            return (
              // biome-ignore lint/a11y/useSemanticElements: as above
              // biome-ignore lint/a11y/useFocusableInteractive: as above
              <div
                key={index}
                role="row"
                aria-rowindex={index + 2}
                className="absolute inset-x-0 grid"
                style={{ ...grid, height: HEIGHT, transform: `translateY(${start}px)` }}
              >
                <Box className={first}>
                  <File line={line} fields={fields} each={each} say={say} onPlace={p.onPlace} />
                </Box>
                {fields.map((field) => (
                  <Box key={field.name} className={isNumber(field) ? "text-end" : ""}>
                    <Shown
                      cell={cellOf(line, field)}
                      field={field}
                      say={say}
                      onPlace={(quote) => p.onPlace(line.file, quote)}
                    />
                  </Box>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Head({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: as above
    // biome-ignore lint/a11y/useFocusableInteractive: as above
    <div role="columnheader" className={cn("min-w-0 px-2 py-1.5 font-medium", className)}>
      {children}
    </div>
  );
}
function Box({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: as above
    <div
      role="cell"
      className={cn(
        "flex min-w-0 flex-col justify-center border-b border-border/50 px-2",
        className,
      )}
    >
      {children}
    </div>
  );
}

function Column(
  p: Pick<Parameters<typeof Rows>[0], "say" | "onEdit" | "onMove" | "onRemove"> & {
    field: Field;
    at: number;
    last: number;
  },
) {
  const { field, say, at, last, onEdit, onMove, onRemove } = p;
  const { name, unit, description } = field;
  const title = (
    <>
      <span className="block truncate">
        {name}
        {unit ? <span className="font-normal text-muted-foreground"> ({unit})</span> : null}
      </span>
      {description ? (
        <span className="block truncate text-xs font-normal text-muted-foreground">
          {description}
        </span>
      ) : null}
    </>
  );
  if (!onEdit || !onMove || !onRemove)
    return (
      <div title={description} className="max-w-52">
        {title}
      </div>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={say("column.menu", { name })}
        title={description}
        className="flex w-full min-w-0 max-w-64 cursor-pointer items-center gap-1 rounded-sm text-start hover:bg-accent"
      >
        <span className="min-w-0 flex-1">{title}</span>
        <Icon name="chevron-down" plain className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => onEdit(field)}>{say("column.change")}</DropdownMenuItem>
        <DropdownMenuItem disabled={!at} onSelect={() => onMove(name, at - 1)}>
          {say("column.left")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={at === last} onSelect={() => onMove(name, at + 1)}>
          {say("column.right")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* a table has a column at least */}
        <DropdownMenuItem disabled={!last} onSelect={() => onRemove(name)}>
          {say("column.remove")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const STATES = {
  waiting: "state.waiting",
  "not opened": "state.not-opened",
  "no text": "state.no-text",
  failed: "state.failed",
  partly: "state.partly",
  "other kind": "state.other-kind",
} as const;

/** The file of a row, and how it stands when that is not "read, and all is there". */
function File(p: {
  line: Line;
  fields: readonly Field[];
  each: boolean;
  say: Say;
  onPlace(file: GridFile): void;
}) {
  const { line, say } = p;
  const { file, row } = line;
  const name = file.path.slice(file.path.lastIndexOf("/") + 1);
  const { state } = file;
  const why = problemOf(line, p.fields) || (state === "no text" ? "" : (file.problem ?? ""));
  const bad = state === "failed" || state === "partly";
  const told = file.old
    ? say("grid.old")
    : // its rows are there: each cell says what was not read
      state !== "done" && !(row >= 0 && (state === "not opened" || state === "waiting"))
      ? say(STATES[state])
      : p.each && row < 0
        ? say("grid.nothing")
        : "";
  // the rows of one file: its name is said once
  const again = row > 0;
  return (
    <>
      <button
        type="button"
        title={file.path}
        aria-label={say("grid.open", { name })}
        className={cn(
          "max-w-full cursor-pointer truncate text-start hover:underline",
          again && "text-muted-foreground/60",
        )}
        onClick={() => p.onPlace(file)}
      >
        {name}
      </button>
      {told && !again ? (
        <span
          className={cn(
            "flex items-center gap-1 truncate text-xs text-muted-foreground",
            bad && "text-destructive",
          )}
          title={why || undefined}
        >
          {bad ? <Icon name="alert" plain className="size-3 shrink-0" /> : null}
          {told}
        </span>
      ) : null}
    </>
  );
}

const textOf = (value: Value, field: Field, say: Say) =>
  typeof value === "boolean"
    ? say(value ? "grid.yes" : "grid.no")
    : field.type === "datetime"
      ? String(value).replace("T", " ")
      : String(value);

function Shown(p: { cell: Cell; field: Field; say: Say; onPlace(quote: string): void }) {
  const { cell, say, field } = p;
  if (cell.is === "none") return null;
  // said by words, and by more than a colour
  if (cell.is === "empty")
    return (
      <span className="text-muted-foreground" title={say("grid.empty")}>
        <span aria-hidden>—</span>
        <span className="sr-only">{say("grid.empty")}</span>
      </span>
    );
  if (cell.is === "waiting" || cell.is === "not opened")
    return (
      <span
        className={cn(
          "truncate text-xs text-muted-foreground",
          cell.is === "waiting" ? "italic" : "self-start rounded-sm border border-dashed px-1",
        )}
      >
        {say(STATES[cell.is])}
      </span>
    );
  if (cell.is === "problem")
    return (
      <span
        className="flex items-start gap-1 text-start text-xs text-destructive"
        title={say("grid.problem", { why: cell.why })}
      >
        <Icon name="alert" plain className="mt-0.5 size-3 shrink-0" />
        <span className="line-clamp-2">{cell.why}</span>
      </span>
    );
  return (
    <span className="max-h-10 overflow-hidden">
      {cell.why ? (
        <span title={say("grid.doubt", { why: cell.why })}>
          <Icon name="alert" plain className="me-1 inline size-3 text-destructive" />
          <span className="sr-only">{say("grid.doubt", { why: cell.why })}</span>
        </span>
      ) : null}
      {cell.values.map(({ value, quote }, i) => {
        const text = textOf(value, field, say);
        return (
          <span key={i}>
            {i ? "; " : null}
            {quote ? (
              <button
                type="button"
                title={say("grid.place", { quote })}
                className={cn(
                  "cursor-pointer tabular-nums hover:underline",
                  isNumber(field) ? "ms-auto text-end" : "text-start",
                  cell.values.length === 1 && !cell.why && "line-clamp-2",
                )}
                onClick={() => p.onPlace(quote)}
              >
                {text}
              </button>
            ) : (
              <span title={text}>{text}</span>
            )}
          </span>
        );
      })}
    </span>
  );
}
