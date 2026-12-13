// PROTOTYPE: shadcn/ui's DropdownMenu and ContextMenu look, without Radix: a list of items in a
// popover at a point, closed by a choice, a click outside or Escape; arrows move, Enter chooses.
// Classes after shadcn/ui new-york's dropdown-menu.tsx (MIT).

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons.tsx";
import { cn } from "./utils.ts";

export interface MenuEntry {
  label: string;
  /** An icon at the left (web/ui/icons.tsx: a name, or an asset's URL). */
  icon?: string;
  /** A key shown at the right ("Ctrl+C"). */
  hint?: string;
  /** A line above it (the start of a group). */
  separator?: boolean;
  destructive?: boolean;
  onSelect(): void;
}

export function Menu({
  at,
  items,
  onClose,
  label,
}: {
  at: { x: number; y: number };
  items: MenuEntry[];
  onClose(): void;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(at);

  useEffect(() => {
    box.current?.focus();
    // keep it inside the window
    const r = box.current?.getBoundingClientRect();
    if (r)
      setPos({
        x: Math.max(4, Math.min(at.x, innerWidth - r.width - 4)),
        y: Math.max(4, Math.min(at.y, innerHeight - r.height - 4)),
      });
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    addEventListener("pointerdown", away, true);
    addEventListener("blur", onClose);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("blur", onClose);
    };
  }, [at, onClose]);

  const choose = (item: MenuEntry | undefined) => {
    onClose();
    item?.onSelect();
  };

  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className="fixed z-[1000] min-w-48 rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-none animate-in fade-in-0 zoom-in-95"
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowDown") setActive((a) => (a + 1) % items.length);
        else if (e.key === "ArrowUp") setActive((a) => (a - 1 + items.length) % items.length);
        else if (e.key === "Enter") choose(items[active]);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a menu's items are fixed while it is open
        <div key={`${item.label}-${i}`}>
          {item.separator && i > 0 ? <div className="-mx-1 my-1 h-px bg-border" /> : null}
          <button
            type="button"
            role="menuitem"
            className={cn(
              "relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none select-none",
              i === active && "bg-accent text-accent-foreground",
              item.destructive && "text-destructive",
            )}
            onPointerEnter={() => setActive(i)}
            onClick={() => choose(item)}
          >
            {items.some((x) => x.icon) ? (
              item.icon ? (
                <Icon name={item.icon} className="size-4 text-muted-foreground" />
              ) : (
                <span className="size-4" />
              )
            ) : null}
            <span className="flex-1">{item.label}</span>
            {item.hint ? (
              <span className="ml-auto pl-4 text-xs tracking-widest text-muted-foreground">
                {item.hint}
              </span>
            ) : null}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
