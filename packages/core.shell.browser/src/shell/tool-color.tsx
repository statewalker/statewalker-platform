// The well of a tool whose value is a color: it shows the color, and opens the browser's own choice
// of one.

import type { ToolValue } from "@statewalker/core.sdk/client";
import { cn } from "@statewalker/core.ui.view-shadcn";
import { useEffect, useRef } from "react";

const HEX = /^#[\da-f]{6}$/i;

/** A color as `#rrggbb`, which the browser's choice of one starts from; undefined for what is none
 * ("none", a gradient). */
export function hexOf(color: string): string | undefined {
  const text = color.trim();
  if (HEX.test(text)) return text.toLowerCase();
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(text);
  if (short)
    return `#${short
      .slice(1)
      .map((c) => c + c)
      .join("")}`.toLowerCase();
  if (
    !/^(?:rgb|hsl)a?\([^)]*\)$|^[a-z]+$/i.test(text) ||
    /^(none|transparent|inherit)$/i.test(text)
  )
    return undefined;
  // the browser knows the names
  const canvas = document.createElement("canvas").getContext?.("2d");
  if (!canvas) return undefined;
  canvas.fillStyle = "#010203";
  canvas.fillStyle = text;
  const read = String(canvas.fillStyle);
  return HEX.test(read) && read !== "#010203" ? read : undefined;
}

export function ColorValue({
  title,
  value,
  enabled,
}: {
  title: string;
  value: Extract<ToolValue, { type: "color" }>;
  enabled: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  const live = useRef(value);
  live.current = value;
  const hex = hexOf(value.is);
  // taken once it is chosen, not at each step of the way there: React's `onChange` hears them all
  useEffect(() => {
    const input = field.current;
    const take = () => input && live.current.set(input.value);
    input?.addEventListener("change", take);
    return () => input?.removeEventListener("change", take);
  }, []);
  useEffect(() => {
    if (field.current) field.current.value = hex ?? "#000000";
  }, [hex]);
  return (
    <span
      className={cn(
        "relative inline-flex size-7 items-center justify-center rounded-md hover:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring pointer-coarse:size-11",
        !enabled && "opacity-50",
      )}
      title={`${title}: ${value.is}`}
    >
      <span
        aria-hidden
        data-color={value.is}
        className={cn(
          "size-4 rounded-sm border border-foreground/40",
          // none: struck through
          !hex &&
            "bg-[linear-gradient(to_top_right,transparent_45%,var(--destructive)_45%,var(--destructive)_55%,transparent_55%)]",
          value.line && hex && "border-4",
        )}
        style={hex ? (value.line ? { borderColor: hex } : { backgroundColor: hex }) : undefined}
      />
      <input
        ref={field}
        type="color"
        aria-label={title}
        disabled={!enabled}
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
      />
    </span>
  );
}
