// The icon bar at the page's start: one icon for each view docked at a side of the centre or below
// it, those of the start first; then what fragments put in the activity bar, for views that are not
// open; at its foot, every other view and the settings. An icon brings its view to the front; the
// one in front folds its side away.

import { cn, Icon } from "@statewalker/core.ui.view-shadcn";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import type { ReactNode } from "react";
import { zoneOf } from "./dock.js";
import { CENTRE } from "./panel.js";
import { SIDES, type Side, type Sides } from "./sides.js";

/** A view of the bar. */
export interface RailView {
  id: string;
  side: Side;
  /** Whether it is on screen: the front one of its group, its side not folded. */
  shown: boolean;
}

/** Where a docked group is: a side, or "main". A view in a zone of its own is where its zone says
 * until it is drawn. */
export function placeOfGroup(group: DockviewGroupPanel, sides: Pick<Sides, "at">): Side | "main" {
  if (group.panels.some((p) => p.id === CENTRE || zoneOf(p) === "main")) return "main";
  const at = sides.at(group.id);
  if (at) return at;
  const zones = group.panels.map(zoneOf);
  return zones.includes("side") ? "start" : zones.includes("below") ? "below" : "end";
}

/** The views of the bar, in its order. */
export function railViews(api: Pick<DockviewApi, "groups">, sides: Pick<Sides, "at">): RailView[] {
  const views = api.groups
    .filter((g) => g.api.location.type === "grid")
    .flatMap((group) => {
      const side = placeOfGroup(group, sides);
      if (side === "main") return [];
      return group.panels.map((p) => ({
        id: p.id,
        side,
        shown: group.api.isVisible && group.activePanel?.id === p.id,
      }));
    });
  return SIDES.flatMap((side) => views.filter((v) => v.side === side));
}

/** A button of the bar. */
export interface RailButton {
  id: string;
  title: string;
  icon: string;
  pressed?: boolean;
  /** It came with an install and was not opened yet, or leads to one. */
  fresh?: boolean;
  /** Its name for a screen reader, where that says more than its title. */
  says?: string;
  /** A line above it. */
  apart?: boolean;
  onClick(): void;
  /** Its menu, at a point of the page. */
  onMenu?(at: { x: number; y: number }): void;
}

/** The mark of what is new, on a button that places it. */
export const FreshMark = () => (
  <span
    data-fresh
    aria-hidden
    className="absolute end-1.5 top-1 size-2 rounded-full bg-primary ring-2 ring-background"
  />
);

const Button = ({ button }: { button: RailButton }) => (
  <>
    {button.apart ? <hr className="mx-2 my-1 w-5 shrink-0 self-center border-border" /> : null}
    <button
      type="button"
      data-rail={button.id}
      title={button.title}
      aria-label={button.says ?? button.title}
      aria-pressed={button.pressed}
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-row text-muted-foreground outline-none",
        "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        button.pressed && "bg-selected text-primary hover:bg-selected hover:text-primary",
      )}
      onClick={button.onClick}
      onContextMenu={(e) => {
        if (!button.onMenu) return;
        e.preventDefault();
        const { right, top } = e.currentTarget.getBoundingClientRect();
        // the menu key's own event gives no point to open at
        button.onMenu(
          e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: right, y: top },
        );
      }}
    >
      <Icon name={button.icon} plain className="size-[18px]" />
      {button.fresh ? <FreshMark /> : null}
    </button>
  </>
);

/** A place in the bar: its icon over its name. */
const Place = ({ button }: { button: RailButton }) => (
  <button
    type="button"
    data-app-place={button.id}
    title={button.title}
    aria-label={button.says}
    aria-current={button.pressed || undefined}
    className={cn(
      "relative flex w-full flex-col items-center gap-0.5 rounded-row px-0.5 py-1.5 text-muted-foreground outline-none",
      "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
      button.pressed && "bg-selected text-primary hover:bg-selected hover:text-primary",
    )}
    onClick={button.onClick}
  >
    <Icon name={button.icon} plain className="size-[18px]" />
    <span className="w-full truncate text-center text-[11px] leading-3.5" dir="auto">
      {button.title}
    </span>
    {button.fresh ? <FreshMark /> : null}
  </button>
);

/** The perspective whose places these are: its icon over its name, and a way to the others. */
const Chosen = ({ button }: { button: RailButton }) => (
  <button
    type="button"
    data-perspective={button.id}
    title={button.says}
    aria-label={button.says}
    aria-haspopup="dialog"
    className={cn(
      "flex w-16 shrink-0 flex-col items-center gap-0.5 rounded-row border py-1.5 outline-none",
      "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
    )}
    onClick={button.onClick}
  >
    <span className="flex items-center ps-2.5">
      <Icon name={button.icon} plain className="size-[18px]" />
      <Icon name="chevron-down" plain className="size-2.5 text-muted-foreground" />
    </span>
    <span className="w-full truncate text-center text-[10px] tracking-tight leading-3.5" dir="auto">
      {button.title}
    </span>
  </button>
);

/** The places of the application, the one in front told. */
const Places = ({ label, places }: { label: string; places: readonly RailButton[] }) => (
  <ul aria-label={label} className="flex w-full shrink-0 flex-col gap-0.5 px-1">
    {places.map((button) => (
      <li key={button.id}>
        <Place button={button} />
      </li>
    ))}
  </ul>
);

/** The bar itself: the application's `places`, if it has them, over the `views` of the one in front;
 * `foot` at its end. */
export const Rail = ({
  label,
  perspective,
  places,
  views,
  foot,
}: {
  label: string;
  /** The perspective the places are of, where there are several. */
  perspective?: RailButton | undefined;
  places?: { label: string; buttons: readonly RailButton[] } | undefined;
  views: readonly RailButton[];
  foot: readonly RailButton[];
}): ReactNode => (
  <nav
    aria-label={label}
    className={cn(
      "sw-bar flex shrink-0 flex-col items-center gap-0.5 border-e py-1",
      places ? "w-17" : "w-11",
    )}
  >
    {/* on a low screen these scroll; the foot stays in sight */}
    <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto [scrollbar-width:none]">
      {places ? (
        <>
          {perspective ? <Chosen button={perspective} /> : null}
          <Places label={places.label} places={places.buttons} />
          {views.length ? (
            <hr className="mx-2 my-1 w-8 shrink-0 self-center border-border" />
          ) : null}
        </>
      ) : null}
      {views.map((button) => (
        <Button key={button.id} button={button} />
      ))}
    </div>
    {foot.map((button) => (
      <Button key={button.id} button={button} />
    ))}
  </nav>
);
