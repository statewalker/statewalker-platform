// A menu at a point (a context menu, a menu bar's drop-down): a list of entries over shadcn/ui's
// DropdownMenu (Radix), opened at `at` by a zero-size anchor and closed by a choice, a click
// outside or Escape.

import { Fragment } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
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
  /** The title of the group it starts, written above it. */
  heading?: string;
  destructive?: boolean;
  /** It is there, but can't be chosen now. */
  disabled?: boolean;
  /** The entries of the submenu it opens; its `onSelect` is not called. */
  items?: PointMenuEntry[];
  onSelect(): void;
}

function Entries({ items, onClose }: { items: PointMenuEntry[]; onClose(): void }) {
  const icons = items.some((x) => x.icon);
  const content = (item: PointMenuEntry) => (
    <>
      {icons ? (
        item.icon ? (
          <Icon name={item.icon} className="size-4 text-muted-foreground" />
        ) : (
          <span className="size-4" />
        )
      ) : null}
      <span className="flex-1">{item.label}</span>
    </>
  );
  return items.map((item, i) => (
    <Fragment key={`${item.label}-${i}`}>
      {item.separator && i > 0 ? <DropdownMenuSeparator /> : null}
      {item.heading ? (
        <DropdownMenuLabel className="py-1 text-xs font-normal text-muted-foreground">
          {item.heading}
        </DropdownMenuLabel>
      ) : null}
      {item.items ? (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{content(item)}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="z-[1000] min-w-48" collisionPadding={4}>
            <Entries items={item.items} onClose={onClose} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      ) : (
        <DropdownMenuItem
          variant={item.destructive ? "destructive" : "default"}
          disabled={item.disabled}
          onSelect={() => {
            onClose();
            item.onSelect();
          }}
        >
          {content(item)}
          {item.hint ? <DropdownMenuShortcut>{item.hint}</DropdownMenuShortcut> : null}
        </DropdownMenuItem>
      )}
    </Fragment>
  ));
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
        <Entries items={items} onClose={onClose} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
