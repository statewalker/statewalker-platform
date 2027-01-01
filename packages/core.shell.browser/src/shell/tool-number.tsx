// The field of a tool whose value is a number ("3 / 12"): what is typed is taken on Enter or as the
// field is left, and held between the bounds.

import type { ToolValue } from "@statewalker/core.sdk/client";
import { useState } from "react";

export function NumberValue({
  title,
  value,
  enabled,
}: {
  title: string;
  value: Extract<ToolValue, { type: "number" }>;
  enabled: boolean;
}) {
  const [typed, setTyped] = useState<string>();
  const known = value.is !== undefined;
  const take = () => {
    const n = Number.parseInt(typed ?? "", 10);
    setTyped(undefined);
    if (!Number.isNaN(n)) value.set(Math.min(value.max, Math.max(value.min, n)));
  };
  return (
    <span className="flex items-center gap-1 text-sm tabular-nums">
      <input
        aria-label={title}
        title={title}
        inputMode="numeric"
        className="h-7 w-10 rounded-md border bg-transparent text-center"
        value={typed ?? value.is ?? ""}
        disabled={!known || !enabled}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={take}
        onKeyDown={(e) => {
          // the arrows, Home and End are the field's, not the row's
          if (e.key !== "Tab" && e.key !== "Escape") e.stopPropagation();
          if (e.key === "Enter") take();
        }}
      />
      <span className="text-muted-foreground">/ {known ? value.max : "–"}</span>
    </span>
  );
}
