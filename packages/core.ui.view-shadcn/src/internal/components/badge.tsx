import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "../cn.js";

// shadcn/ui Badge (new-york, Tailwind v4), without `asChild`.
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        destructive: "border-transparent bg-destructive text-white",
        outline: "text-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

const DOTS = {
  idle: "bg-muted-foreground/50",
  busy: "bg-primary animate-pulse motion-reduce:animate-none",
  good: "bg-green-600 dark:bg-green-500",
  bad: "bg-destructive",
} as const;

/** How something stands (a build, a run): a coloured dot and its word. A badge would look like a
 * button beside the buttons of its row. */
function Status({
  tone,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone: keyof typeof DOTS }) {
  return (
    <span
      data-slot="status"
      data-tone={tone}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap",
        tone === "bad" ? "text-destructive" : "text-muted-foreground",
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOTS[tone])} />
      {children}
    </span>
  );
}

export { Badge, badgeVariants, Status };
