import type * as React from "react";
import { cn } from "../cn.js";

// A part of a panel, as development environments draw it: a small title with its actions, the
// content under it, and a thin line from the part before. No frame and no shadow: the panel is the
// frame.

type Props = React.ComponentProps<"div">;

export function Section({ className, ...props }: Props) {
  return (
    <div
      data-slot="section"
      className={cn(
        "flex min-w-0 flex-col gap-2 [[data-slot=section]+&]:border-t [[data-slot=section]+&]:pt-3",
        className,
      )}
      {...props}
    />
  );
}

export function SectionHeader({ className, ...props }: Props) {
  return (
    <div
      data-slot="section-header"
      className={cn("flex items-start justify-between gap-2", className)}
      {...props}
    />
  );
}

export function SectionTitle({ className, ...props }: Props) {
  return (
    <div data-slot="section-title" className={cn("font-medium text-sm", className)} {...props} />
  );
}

export function SectionDescription({ className, ...props }: Props) {
  return (
    <div
      data-slot="section-description"
      className={cn("text-muted-foreground text-xs", className)}
      {...props}
    />
  );
}

export function SectionContent({ className, ...props }: Props) {
  return (
    <div
      data-slot="section-content"
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    />
  );
}
