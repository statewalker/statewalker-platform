// The zones outside the dock: a tablet's side and bottom zones as drawers, and a phone's one
// panel with its bottom tab bar and "More" menu. Both render the model's layout of their mode.
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@statewalker/ui.view.shadcn";
import { useEffect, useState } from "react";
import type { WhenContext, Workbench, WorkbenchState, Zone } from "../src/index.js";
import { SurfaceContent, ViewContent, ViewTitleActions } from "./dock.js";
import { dropdownMenuFamily, MenuEntries } from "./menus.js";

const SIDE_ZONES = ["left", "right", "bottom"] as const;
type SideZone = (typeof SIDE_ZONES)[number];

const ZONE_LABELS: Record<Zone, string> = {
  center: "Centre zone",
  left: "Left zone",
  right: "Right zone",
  bottom: "Bottom zone",
};

/** A zone's name in the interface language: `Left zone`, and its short form `Left`. */
const zoneLabel = (workbench: Workbench, zone: Zone) =>
  workbench.text(`zones.${zone}`, ZONE_LABELS[zone]);
const zoneShort = (workbench: Workbench, zone: Zone) =>
  workbench.text(`zones.${zone}.short`, ZONE_LABELS[zone].replace(" zone", ""));
/** "Close <title>", in the interface language. */
const closeLabel = (workbench: Workbench, title: string) =>
  workbench.text("view.close", "Close {title}", { title });

/** An open view's title (its panel's, its instance's, else its view's). */
const titleOf = (workbench: Workbench, id: string) => workbench.title(id);

/**
 * A tablet's side and bottom zones: a button per zone in a strip above the dock, each opening
 * its zone as a drawer over the dock. A view made active in a side zone opens its drawer.
 */
export function ZoneDrawers({ workbench, state }: { workbench: Workbench; state: WorkbenchState }) {
  const [open, setOpen] = useState<SideZone>();
  const { layout } = state;
  const activeZone = layout.active === undefined ? undefined : workbench.zoneOf(layout.active);
  useEffect(() => {
    if (activeZone && activeZone !== "center") setOpen(activeZone);
  }, [activeZone, layout.active]);
  return (
    <>
      <div
        data-testid="zone-strip"
        className="flex h-8 shrink-0 items-center gap-1 border-b bg-muted px-2 text-xs"
      >
        {SIDE_ZONES.map((zone) => (
          <Button
            key={zone}
            variant={open === zone ? "secondary" : "ghost"}
            size="sm"
            className={zone === "right" ? "ml-auto h-6" : "h-6"}
            aria-label={zoneLabel(workbench, zone)}
            aria-expanded={open === zone}
            onClick={() => setOpen(open === zone ? undefined : zone)}
          >
            {zoneShort(workbench, zone)} ({layout.zones[zone].length})
          </Button>
        ))}
      </div>
      {open && (
        <Drawer
          zone={open}
          workbench={workbench}
          state={state}
          onClose={() => setOpen(undefined)}
        />
      )}
    </>
  );
}

const DRAWER_PLACES: Record<SideZone, string> = {
  left: "inset-y-0 left-0 w-80 max-w-[85vw] border-r",
  right: "inset-y-0 right-0 w-80 max-w-[85vw] border-l",
  bottom: "inset-x-0 bottom-0 h-1/2 border-t",
};

function Drawer({
  zone,
  workbench,
  state,
  onClose,
}: {
  zone: SideZone;
  workbench: Workbench;
  state: WorkbenchState;
  onClose: () => void;
}) {
  const ids = state.layout.zones[zone];
  const active = state.layout.active;
  const [local, setLocal] = useState<string>();
  const shown =
    active !== undefined && ids.includes(active)
      ? active
      : local !== undefined && ids.includes(local)
        ? local
        : ids[0];
  return (
    <>
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        className="fixed inset-0 z-40 bg-black/30"
        onClick={onClose}
      />
      <section
        aria-label={zoneLabel(workbench, zone)}
        data-zone={zone}
        className={`fixed z-50 flex flex-col bg-background text-foreground shadow-lg ${DRAWER_PLACES[zone]}`}
      >
        <header className="flex h-9 shrink-0 items-center gap-1 border-b bg-muted px-1">
          <div
            role="tablist"
            aria-label={zoneLabel(workbench, zone)}
            className="flex min-w-0 flex-1 gap-1"
          >
            {ids.map((id) => (
              <span key={id} className="flex items-center">
                <button
                  type="button"
                  role="tab"
                  aria-selected={id === shown}
                  className={`rounded-sm px-2 py-1 text-sm ${id === shown ? "bg-background" : "text-muted-foreground"}`}
                  onClick={() => {
                    setLocal(id);
                    workbench.setActive(id);
                  }}
                >
                  {titleOf(workbench, id)}
                </button>
                <button
                  type="button"
                  aria-label={closeLabel(workbench, titleOf(workbench, id))}
                  className="px-1 text-muted-foreground"
                  onClick={() => void workbench.requestClose(id)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={workbench.text("zones.close", "Close drawer")}
            onClick={onClose}
          >
            <span aria-hidden="true">✕</span>
          </Button>
        </header>
        <div className="min-h-0 flex-1">
          {shown ? (
            <ViewContent workbench={workbench} view={shown} />
          ) : (
            <p className="p-4 text-sm text-muted-foreground">
              {workbench.text("zones.empty", "No views here.")}
            </p>
          )}
        </div>
      </section>
    </>
  );
}

/** How many entries the phone's tab bar shows before the rest go to "More". */
export const PHONE_TABS = 4;

/**
 * How far (CSS pixels) the More menu and its submenus keep from the window's bottom: the tab
 * bar's height (`h-14`) and a gap, so no menu covers the bar.
 */
const ABOVE_TAB_BAR = { bottom: 56 + 4 };

interface PhoneEntry {
  readonly id: string;
  readonly title: string;
  readonly surface?: string;
}

/**
 * The phone's entries in tab order: the open views of the left zone first (the Explorer: how the
 * user gets to everything else, so it never drops off the bar), then the others in the order
 * they opened, then the docked surfaces.
 */
function phoneEntries(workbench: Workbench, state: WorkbenchState): PhoneEntry[] {
  const left = (id: string) => workbench.zoneOf(id) === "left";
  const views = [...state.opened.filter(left), ...state.opened.filter((id) => !left(id))];
  return [
    ...views.map((id) => ({ id, title: titleOf(workbench, id) })),
    ...state.docked.map((d) => ({ id: d.id, title: d.title, surface: d.surfaceId })),
  ];
}

/**
 * The tab bar's entries: the first `PHONE_TABS`, the shown one replacing the last when it is not
 * among them; the left zone's views lead, so they stay on the bar however many editors are open.
 */
function phoneTabs(entries: readonly PhoneEntry[], shown: PhoneEntry | undefined): PhoneEntry[] {
  const tabs = entries.slice(0, PHONE_TABS);
  if (!shown || tabs.includes(shown)) return tabs;
  return [...tabs.slice(0, PHONE_TABS - 1), shown];
}

/**
 * A phone: one panel (the active view, or a docked surface) under a header with its title, its
 * title actions (Save, say) and a close button; a bottom tab bar of the open views and docked
 * surfaces, the left zone's first; and a "More" menu with the rest, the views not open and the
 * menu bar's menus, none of them over the tab bar. Every control is at least 44 px tall.
 */
export function PhoneShell({
  workbench,
  state,
  context,
}: {
  workbench: Workbench;
  state: WorkbenchState;
  context: WhenContext;
}) {
  const [surfaceShown, setSurfaceShown] = useState<string>();
  const entries = phoneEntries(workbench, state);
  const surface = state.docked.find((d) => d.surfaceId === surfaceShown);
  const shownId = surface?.id ?? state.layout.active ?? state.opened[0];
  const shown = entries.find((e) => e.id === shownId);
  const tabs = phoneTabs(entries, shown);
  const overflow = entries.filter((e) => !tabs.includes(e));
  const closed = state.views.filter((v) => !v.multiple && !state.opened.includes(v.id));
  const menus = workbench.menu("menubar", context);
  const show = (entry: PhoneEntry) => {
    if (entry.surface) {
      setSurfaceShown(entry.surface);
      return;
    }
    setSurfaceShown(undefined);
    workbench.setActive(entry.id);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header
        data-testid="phone-header"
        className="flex h-11 shrink-0 items-center gap-1 border-b bg-muted pl-3"
      >
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">{shown?.title ?? ""}</h1>
        {shown && !shown.surface && <ViewTitleActions workbench={workbench} view={shown.id} />}
        {shown && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-none"
            aria-label={closeLabel(workbench, shown.title)}
            onClick={() =>
              shown.surface
                ? workbench.closeSurface(shown.surface)
                : void workbench.requestClose(shown.id)
            }
          >
            <span aria-hidden="true">✕</span>
          </Button>
        )}
      </header>
      <main data-testid="phone-panel" className="min-h-0 flex-1 overflow-auto">
        {shown?.surface ? (
          <SurfaceContent workbench={workbench} surface={shown.surface} />
        ) : shown ? (
          <ViewContent key={shown.id} workbench={workbench} view={shown.id} />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            {workbench.text("phone.empty", "Open a view from More.")}
          </p>
        )}
      </main>
      <nav
        className="flex h-14 shrink-0 items-stretch border-t bg-muted"
        aria-label={workbench.text("phone.tabbar", "Tab bar")}
      >
        <div
          role="tablist"
          aria-label={workbench.text("phone.views", "Views")}
          className="flex min-w-0 flex-1"
        >
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              title={entry.title}
              aria-selected={entry === shown}
              className={`flex min-w-0 flex-1 items-center justify-center px-1 text-xs leading-tight ${entry === shown ? "font-semibold text-foreground" : "text-muted-foreground"}`}
              onClick={() => show(entry)}
            >
              {/* Two lines, broken anywhere (`cheatsheet.md`): a label is read whole, not cut. */}
              <span className="line-clamp-2 text-center [overflow-wrap:anywhere]">
                {entry.title}
              </span>
            </button>
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="h-full rounded-none px-4"
              aria-label={workbench.text("phone.more", "More")}
            >
              {workbench.text("phone.more", "More")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            data-testid="phone-more"
            align="end"
            side="top"
            collisionPadding={ABOVE_TAB_BAR}
            className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
          >
            {overflow.map((entry) => (
              <DropdownMenuItem key={entry.id} onSelect={() => show(entry)}>
                {entry.title}
              </DropdownMenuItem>
            ))}
            {overflow.length > 0 && closed.length > 0 && <DropdownMenuSeparator />}
            {closed.length > 0 && (
              <DropdownMenuLabel>{workbench.text("phone.open", "Open")}</DropdownMenuLabel>
            )}
            {closed.map((view) => (
              <DropdownMenuItem
                key={view.id}
                onSelect={() => {
                  setSurfaceShown(undefined);
                  workbench.open(view.id);
                }}
              >
                {view.title}
              </DropdownMenuItem>
            ))}
            {menus.length > 0 && <DropdownMenuSeparator />}
            <MenuEntries
              nodes={menus}
              family={dropdownMenuFamily}
              run={(command) => void workbench.execute(command)}
              collisionPadding={ABOVE_TAB_BAR}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </div>
  );
}
