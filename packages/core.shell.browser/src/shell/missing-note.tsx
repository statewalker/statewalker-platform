// Why a feature can't work yet, and the button that changes it: one look for every view that says
// so (a model nobody chose yet, `missingModel` of system.agents).

import { Button, cn } from "@statewalker/core.ui.view-shadcn";

export interface Missing {
  /** What is missing, in the reader's language. */
  why: string;
  /** What they can do about it: its first is the button. */
  actions?: readonly { label: string }[] | null;
}

/** `missing` as a line with its button; nothing when nothing is missing. `onAct` does the first
 * action, as an action of the view. */
export function MissingNote({
  missing,
  onAct,
  className,
}: {
  missing: Missing | null | undefined;
  onAct(): void;
  className?: string;
}) {
  if (!missing?.why) return null;
  const label = missing.actions?.[0]?.label;
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-2 text-sm", className)}>
      <span className="text-muted-foreground">{missing.why}</span>
      {label ? (
        <Button size="sm" variant="outline" onClick={onAct}>
          {label}
        </Button>
      ) : null}
    </div>
  );
}
