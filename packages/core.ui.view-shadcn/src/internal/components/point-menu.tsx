// A menu at a point (a context menu, a menu bar's drop-down): a list of entries over shadcn/ui's
// DropdownMenu (Radix), opened at `at` by a zero-size anchor and closed by a choice, a click
// outside or Escape.

import { Fragment } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "./dropdown-menu.js";
import { Icon } from "./icon.js";

export interface PointMenuEntry {
  label: string;
  /** An icon at the left (`Icon`: a name, or an asset's URL). */
  icon?: string;
  /** A key shown at the right ("Ctrl+C"). */
  hint?: string;
  /** A line above it (the start of a group). */
  separator?: boolean;
  destructive?: boolean;
  onSelect(): void;
}

export function PointMenu({
  at,
  items,
  onClose,
  label,
}: {
  at: { x: number; y: number };
  items: PointMenuEntry[];
  onClose(): void;
  label: string;
}) {
  const icons = items.some((x) => x.icon);
  return (
    <DropdownMenu open modal={false} onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed size-0"
          style={{ left: at.x, top: at.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={label}
        // Radix names the content by its trigger, an empty anchor here: the label names it instead
        aria-labelledby={undefined}
        align="start"
        sideOffset={0}
        collisionPadding={4}
        className="z-[1000] min-w-48"
        // The release of a long press focuses the row under the finger (#635): that is not a
        // move away from the menu, which a click outside or Escape still closes.
        onFocusOutside={(e) => e.preventDefault()}
      >
        {items.map((item, i) => (
          <Fragment key={`${item.label}-${i}`}>
            {item.separator && i > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              variant={item.destructive ? "destructive" : "default"}
              onSelect={() => {
                onClose();
                item.onSelect();
              }}
            >
              {icons ? (
                item.icon ? (
                  <Icon name={item.icon} className="size-4 text-muted-foreground" />
                ) : (
                  <span className="size-4" />
                )
              ) : null}
              <span className="flex-1">{item.label}</span>
              {item.hint ? <DropdownMenuShortcut>{item.hint}</DropdownMenuShortcut> : null}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
