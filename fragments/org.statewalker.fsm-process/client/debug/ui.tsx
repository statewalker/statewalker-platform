// The debugger's small pieces (statewalker/statewalker-platform#483), as the process debugger
// prototype's: actor colours, an expandable value tree, value and time formatting.

import { cn } from "@statewalker/core.ui.view-shadcn";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { Actor } from "../../src/debug-run.js";

export const ACTOR_CLASS: Record<Actor, string> = {
  system: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  agent: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30",
  tool: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  user: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
};
export const ACTOR_FILL: Record<Actor, string> = {
  system: "bg-sky-500",
  agent: "bg-violet-500",
  tool: "bg-amber-500",
  user: "bg-emerald-500",
};

export function ActorBadge({ actor, className }: { actor?: Actor; className?: string }) {
  if (!actor) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-1 text-[10px] leading-4 font-medium",
        ACTOR_CLASS[actor],
        className,
      )}
    >
      {actor}
    </span>
  );
}

export function short(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (Array.isArray(value)) return `Array(${value.length})`;
  if (typeof value === "object")
    return `{${Object.keys(value).slice(0, 3).join(", ")}${Object.keys(value).length > 3 ? ", …" : ""}}`;
  if (typeof value === "string") return JSON.stringify(value);
  return String(value);
}

export const fmtMs = (ms: number) =>
  ms < 1000
    ? `${ms} ms`
    : ms < 60000
      ? `${(ms / 1000).toFixed(1)} s`
      : `${Math.floor(ms / 60000)} m ${Math.round((ms % 60000) / 1000)} s`;

function valueClass(v: unknown) {
  if (typeof v === "string") return "text-emerald-700 dark:text-emerald-400";
  if (typeof v === "number" || typeof v === "boolean") return "text-blue-700 dark:text-blue-400";
  if (v === null || v === undefined) return "text-muted-foreground";
  return "text-muted-foreground";
}

/** An expandable value, DevTools-style. `changed` highlights the keys a step just set. */
export function ValueTree({
  name,
  value,
  depth = 0,
  changed,
  path = name,
  open: initiallyOpen = depth < 1,
}: {
  name: string;
  value: unknown;
  depth?: number;
  changed?: Set<string>;
  path?: string;
  open?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const composite = value !== null && typeof value === "object";
  const hot =
    changed &&
    [...changed].some((k) => k === path || k.startsWith(`${path}.`) || path.startsWith(`${k}.`));
  return (
    <div className="font-mono text-xs leading-5">
      <button
        type="button"
        className={cn(
          "flex w-full items-center gap-1 rounded-sm px-1 text-start hover:bg-accent",
          hot && "bg-amber-400/20",
        )}
        style={{ paddingInlineStart: depth * 12 + 4 }}
        onClick={() => composite && setOpen(!open)}
      >
        {composite ? (
          open ? (
            <ChevronDown className="size-3 shrink-0" />
          ) : (
            <ChevronRight className="size-3 shrink-0" />
          )
        ) : (
          <span className="w-3 shrink-0" />
        )}
        <span className="text-purple-700 dark:text-purple-300">{name}</span>
        <span className="text-muted-foreground">:</span>
        <span className={cn("truncate", valueClass(value))}>{short(value)}</span>
      </button>
      {composite &&
        open &&
        Object.entries(value as object).map(([k, v]) => (
          <ValueTree
            key={k}
            name={k}
            value={v}
            depth={depth + 1}
            changed={changed}
            path={path ? `${path}.${k}` : k}
            open={false}
          />
        ))}
    </div>
  );
}

/** Top-level data as a list of trees (no root node). */
export function DataTree({
  data,
  changed,
}: {
  data: Record<string, unknown>;
  changed?: Set<string>;
}) {
  return (
    <div>
      {Object.entries(data).map(([k, v]) => (
        <ValueTree key={k} name={k} value={v} changed={changed} path={k} open={false} />
      ))}
    </div>
  );
}

/** A text input committed on blur or Enter, never a keystroke at a time: each commit is an
 * action on the server (a breakpoint's condition). */
export function ConditionInput({
  value,
  onCommit,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => draft !== value && onCommit(draft);
  return (
    <input
      {...rest}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}
