// The tables of the view: their columns, what is wrong with one, and in a database of files their
// names and which there are.

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Input,
} from "@statewalker/core.ui.view-shadcn";
import { useId, useRef, useState } from "react";
import { NOT_MADE, type TableInfo } from "../src/api.js";
import { nameIn } from "../src/engine/kinds.js";
import type { Say } from "./say.js";

export const quoted = (name: string) =>
  /^[a-z_][a-z0-9_]*$/i.test(name) ? name : `"${name.replaceAll('"', '""')}"`;
export const firstRows = (name: string) => `select * from ${quoted(name)} limit 100`;

function problemOf(t: TableInfo, say: Say): string | undefined {
  const file = t.file ? nameIn(t.file) : "";
  if (t.problem?.startsWith(NOT_MADE))
    return say("tables.made.none", { reason: t.problem.slice(NOT_MADE.length) });
  if (t.problem === "empty") return say("tables.empty");
  if (t.problem === "gone") return say("tables.gone");
  if (t.problem === "not-found") return say("tables.missing", { file });
  if (t.problem === "old-excel") return say("tables.oldexcel");
  return t.problem;
}

interface Acts {
  onOpen(name: string): void;
  /** Absent where they may not be corrected. */
  onRange?: ((table: TableInfo, range: string) => void) | undefined;
  onRename?: ((name: string, to: string) => void) | undefined;
  onRemove?: ((name: string) => void) | undefined;
  /** Runs the script that makes the data of the file at `uri`; absent for who may not. */
  onMake?: ((uri: string) => void) | undefined;
  /** The scripts that run for it. */
  making: ReadonlySet<string>;
}

export function Tables(p: Acts & { tables: readonly TableInfo[]; say: Say; files: boolean }) {
  const { tables, say } = p;
  const [shown, setShown] = useState<string>();
  const [naming, setNaming] = useState<string>();
  /** The table to name once its menu is closed, which gives the focus back first. */
  const toName = useRef<string>(undefined);
  const open = shown ?? tables[0]?.name;
  return (
    <ul aria-label={say("tables.title")} className="text-xs">
      {tables.map((t) => (
        <li key={t.name} className="border-b">
          <div className="flex items-center gap-1 pe-1">
            {naming === t.name ? (
              <Name
                name={t.name}
                say={say}
                onDone={(to) => {
                  setNaming(undefined);
                  if (to && to !== t.name) p.onRename?.(t.name, to);
                }}
              />
            ) : (
              <button
                type="button"
                aria-expanded={t.name === open}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 px-2 py-1 text-start hover:bg-accent"
                onClick={() => setShown(t.name === open ? "" : t.name)}
              >
                <Icon name={t.name === open ? "chevron-down" : "chevron-right"} plain />
                <span className="min-w-0 flex-1 truncate font-mono" title={t.name}>
                  {t.name}
                </span>
                {t.problem ? (
                  <Icon name="triangle-alert" plain />
                ) : (
                  <span
                    className="shrink-0 tabular-nums text-muted-foreground"
                    title={say("answer.count", { count: t.rows.toLocaleString() })}
                  >
                    {t.rows.toLocaleString()}
                  </span>
                )}
              </button>
            )}
            {t.problem ? null : (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`${say("query.run")}: ${firstRows(t.name)}`}
                title={firstRows(t.name)}
                onClick={() => p.onOpen(t.name)}
              >
                <Icon name="play" plain />
              </Button>
            )}
            {p.onRename && p.onRemove ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={say("tables.more", { name: t.name })}
                    title={say("tables.more", { name: t.name })}
                  >
                    <Icon name="ellipsis" plain />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  onCloseAutoFocus={(e) => {
                    if (toName.current === undefined) return;
                    e.preventDefault();
                    setNaming(toName.current);
                    toName.current = undefined;
                  }}
                >
                  <DropdownMenuItem onSelect={() => (toName.current = t.name)}>
                    <Icon name="pencil" plain />
                    {say("tables.rename")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => p.onRemove?.(t.name)}>
                    <Icon name="x" plain />
                    {say("tables.remove")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
          {t.name === open ? <Details t={t} {...p} /> : null}
        </li>
      ))}
    </ul>
  );
}

function Name({ name, say, onDone }: { name: string; say: Say; onDone(to?: string): void }) {
  // once: a field that goes away loses the focus too
  const over = useRef(false);
  const done = (to?: string) => {
    if (over.current) return;
    over.current = true;
    onDone(to);
  };
  return (
    <form
      className="min-w-0 flex-1 px-1 py-0.5"
      onSubmit={(e) => {
        e.preventDefault();
        done(String(new FormData(e.currentTarget).get("name")).trim());
      }}
    >
      <Input
        name="name"
        aria-label={say("tables.name")}
        defaultValue={name}
        autoFocus
        maxLength={200}
        className="h-6 px-1.5 font-mono text-xs"
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => e.key === "Escape" && done()}
        onBlur={(e) => done(e.currentTarget.value.trim())}
      />
    </form>
  );
}

/** When a script made the table's data, or why it did not, and the button that has it made again. */
function MadeBy({ t, say, onMake, making }: { t: TableInfo; say: Say } & Acts) {
  const { file = "", made } = t;
  if (!made && !t.problem?.startsWith(NOT_MADE)) return null;
  const now = making.has(file);
  return (
    <>
      {made ? (
        <p className="ps-5 text-muted-foreground">
          {say("tables.made", { time: new Date(made.at).toLocaleString() })}
        </p>
      ) : null}
      {made?.failed ? (
        <p className="whitespace-pre-wrap ps-5 text-destructive">
          {say("tables.made.failed", { reason: made.failed })}
        </p>
      ) : null}
      {onMake ? (
        <Button
          size="xs"
          variant="outline"
          className="my-1 ms-5"
          disabled={now}
          onClick={() => onMake(file)}
        >
          <Icon name="refresh-cw" plain />
          {say(now ? "tables.made.making" : "tables.made.again")}
        </Button>
      ) : null}
    </>
  );
}

function Details(p: { t: TableInfo; say: Say; files: boolean } & Acts) {
  const { t, say, files, onRange } = p;
  // one table is open at a time, so one field of cells
  const id = useId();
  const problem = problemOf(t, say);
  return (
    <div className="px-2 pb-2">
      {files && t.file ? (
        <p className="truncate ps-5 text-muted-foreground" title={t.file}>
          {[nameIn(t.file), t.sheet !== t.name && t.sheet].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {problem ? <p className="whitespace-pre-wrap text-muted-foreground">{problem}</p> : null}
      <MadeBy {...p} />
      {t.asText ? (
        <p className="text-muted-foreground">
          {say("tables.astext", { columns: t.asText.join(", ") })}
        </p>
      ) : null}
      {t.unsaved ? (
        <p className="text-muted-foreground">
          {say("tables.unsaved", { count: t.unsaved.toLocaleString() })}
        </p>
      ) : null}
      <ul>
        {t.columns.map((c) => (
          <li key={c.name} className="flex gap-2 py-0.5 ps-5">
            <span className="min-w-0 flex-1 truncate font-mono" title={c.name}>
              {c.name}
            </span>
            <span className="shrink-0 text-muted-foreground">{c.type.toLowerCase()}</span>
          </li>
        ))}
      </ul>
      {t.sheet === undefined || !onRange ? null : (
        <form
          key={t.range}
          className="flex items-center gap-1 pt-1 ps-5"
          onSubmit={(e) => {
            e.preventDefault();
            onRange(t, String(new FormData(e.currentTarget).get("range")).trim());
          }}
        >
          <label
            htmlFor={id}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-muted-foreground"
          >
            {say("tables.range")}
            <Input
              id={id}
              name="range"
              defaultValue={t.range ?? ""}
              title={say("tables.range.hint")}
              placeholder="A3:F120"
              pattern="[A-Za-z]{1,3}[0-9]+:[A-Za-z]{1,3}[0-9]+"
              className="h-6 min-w-0 px-1.5 font-mono text-xs"
            />
          </label>
          <Button
            type="submit"
            size="icon-xs"
            variant="ghost"
            aria-label={say("tables.range.use")}
            title={say("tables.range.use")}
          >
            <Icon name="check" plain />
          </Button>
        </form>
      )}
    </div>
  );
}
