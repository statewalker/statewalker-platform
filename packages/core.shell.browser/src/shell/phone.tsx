// A phone's page around the file in front: the drawer that holds the views of a side (from below,
// those that tell of the file), and the bar
// at the foot, in reach of a thumb: the files, what fragments put in the activity and status bars,
// the commands and the views at the other side.

import type { ViewPlace } from "@statewalker/core.sdk/views";
import { Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useEffect, useRef } from "react";
import { FreshMark } from "./rail.js";
import type { Column } from "./sides.js";
import { meetPlace } from "./view-place.js";

/** A view as a phone knows it. */
export interface PhoneView {
  id: string;
  type: string | undefined;
  /** Where its page puts it when its type has no wish: the layout's zone, its client half's. */
  zone: "main" | "side" | "aside" | "below" | "settings";
  /** Its type's wishes; none when the application's layout placed it. */
  places: readonly ViewPlace[];
}

/** Where a view is on a phone: in front, as files are, or in the drawer of a side; those below are
 * at the end. */
export function phonePlace(
  view: PhoneView,
  views: readonly PhoneView[],
  seen: readonly string[] = [],
): "front" | Column {
  const others = views.filter((v) => v.id !== view.id && !seen.includes(v.id));
  const met = meetPlace(
    view.places,
    others.map(({ id, type }) => ({ id, type, floating: false })),
  );
  if (met?.kind === "floating") return "front";
  if (met?.kind === "beside") {
    const mate = others.find((v) => v.id === met.referencePanel);
    return mate ? phonePlace(mate, views, [...seen, view.id]) : "front";
  }
  const zone = met?.zone ?? view.zone;
  return zone === "side" ? "start" : zone === "aside" || zone === "below" ? "end" : "front";
}

/** A button of the bar or of a drawer: an icon with its name for a screen reader. */
export interface PhoneAction {
  id: string;
  label: string;
  icon: string;
  /** Its name in the bar, where the whole one is long. */
  short?: string;
  pressed?: boolean;
  /** It leads to something that came with an install. */
  fresh?: boolean;
  run(): void;
}

const Action = ({ action }: { action: PhoneAction }) => (
  <Button
    variant="ghost"
    size="icon"
    className={cn("size-11 shrink-0", action.pressed && "bg-selected text-primary")}
    aria-label={action.label}
    aria-pressed={action.pressed}
    title={action.label}
    onClick={action.run}
  >
    <Icon name={action.icon} plain className="size-5" />
  </Button>
);

/** A button of the bar, with its name. */
const Named = ({ action, place }: { action: PhoneAction; place?: boolean }) => (
  <button
    type="button"
    className={cn(
      "relative flex h-12 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-md px-0.5 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
      action.pressed && "text-primary",
    )}
    // the words it shows come first, for who says them to press it
    aria-label={action.short ? `${action.short}: ${action.label}` : action.label}
    aria-pressed={place ? undefined : action.pressed}
    aria-current={(place && action.pressed) || undefined}
    onClick={action.run}
  >
    <Icon name={action.icon} plain className="size-5" />
    <span className="max-w-full truncate text-[11px] leading-4">
      {action.short ?? action.label}
    </span>
    {action.fresh ? <FreshMark /> : null}
  </button>
);

/** The bar at the foot of a phone's page. */
export const PhoneBar = ({
  label,
  actions,
  perspective,
  places,
}: {
  label: string;
  actions: readonly PhoneAction[];
  /** The perspective the places are of, where there are several. */
  perspective?: PhoneAction | undefined;
  /** The places of the application, before the rest. */
  places?: { label: string; actions: readonly PhoneAction[] } | undefined;
}) => (
  <nav
    aria-label={label}
    className="sw-bar flex shrink-0 items-center overflow-x-auto border-t px-1 pb-[env(safe-area-inset-bottom)] [scrollbar-width:none]"
  >
    {perspective ? <Named action={perspective} /> : null}
    {places ? (
      <ul
        aria-label={places.label}
        className="flex items-center"
        // as wide each as the button before them
        style={{ flex: Math.max(places.actions.length, 1) }}
      >
        {places.actions.map((action) => (
          <li key={action.id} className="flex min-w-0 flex-1">
            <Named action={action} place />
          </li>
        ))}
      </ul>
    ) : null}
    {actions.map((action) => (
      <Named key={action.id} action={action} />
    ))}
  </nav>
);

/** The views of a side, over the file: one shown, the others by their icons. A tap beside it, or
 * Escape, closes it. */
export function Drawer({
  side,
  title,
  views,
  closeLabel,
  onClose,
  leave,
  sheet,
  className,
  children,
}: {
  side: Column;
  /** From below, over half of the file, which can be worked in beside it. */
  sheet?: boolean;
  /** The name of the view shown. */
  title: string;
  views: readonly PhoneAction[];
  closeLabel: string;
  onClose(): void;
  /** Closes the view shown, for good; none for one that stays. */
  leave?: { label: string; run(): void } | undefined;
  className?: string;
  children: ReactNode;
}) {
  const drawer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    drawer.current?.focus();
    // closed, the keys go back to what opened it, unless something else has them
    return () => {
      const now = document.activeElement;
      if ((!now || now === document.body) && before instanceof HTMLElement) before.focus();
    };
  }, []);
  // Escape closes it from within, and when a view that went took the focus with it
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = document.activeElement;
      const here = !at || at === document.body || drawer.current?.contains(at);
      if (e.key === "Escape" && !e.defaultPrevented && here) close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className={cn("absolute z-40 flex", sheet ? "inset-x-0 bottom-0 h-1/2" : "inset-0")}>
      {sheet ? null : (
        <button
          type="button"
          tabIndex={-1}
          aria-label={closeLabel}
          className="absolute inset-0 bg-black/35"
          onClick={onClose}
        />
      )}
      <div
        ref={drawer}
        // not modal: the menus of the view in it, and its keys, stay its own
        role="dialog"
        aria-modal="false"
        aria-label={title}
        tabIndex={-1}
        data-drawer={side}
        className={cn(
          "relative flex h-full flex-col bg-background shadow-lg outline-none",
          sheet ? "w-full rounded-t-lg border-t" : "w-[min(85vw,24rem)]",
          side === "end" && !sheet && "ms-auto",
          className,
        )}
      >
        {views.length > 1 && !sheet ? (
          <div className="sw-bar flex shrink-0 gap-1 overflow-x-auto border-b px-2">
            {views.map((view) => (
              <Action key={view.id} action={view} />
            ))}
          </div>
        ) : null}
        <div className="flex min-h-11 shrink-0 items-center ps-3 pe-1">
          <strong className="min-w-0 flex-1 truncate font-semibold text-sm" dir="auto">
            {title}
          </strong>
          {sheet ? (
            <Button variant="ghost" size="icon" aria-label={closeLabel} onClick={onClose}>
              <Icon name="chevron-down" plain />
            </Button>
          ) : null}
          {leave ? (
            <Button variant="ghost" size="icon" aria-label={leave.label} onClick={leave.run}>
              <Icon name="x" plain />
            </Button>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  );
}
