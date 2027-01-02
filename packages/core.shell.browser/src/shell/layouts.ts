// A layout per device mode (statewalker/statewalker-root#831, N7; apps/notes' "three device modes,
// a layout remembered per mode", statewalker-root#253). Which surfaces are open is the runtime's
// (its view objects are shared by every connection); how this page arranges them is this
// browser's: DockView's arrangement for the desktop and the tablet, the tab in front for the
// phone, kept per runtime and mode, this window's in its session, the last one in localStorage for a
// new window. A saved arrangement comes back with only the
// surfaces still open. Under right-to-left (statewalker-root ADR rtl-and-white-labelling, decision
// 2) the zones are mirrored, and the arrangement is kept apart (`…:<mode>:rtl`): nothing migrates.

import type { SurfaceGroup, SurfaceInfo } from "@statewalker/core.sdk/client";
import { appPlaces } from "./app-places.js";
import type { TextDirection } from "./direction.js";
import { CHOSEN_ZONES, type ChosenZone } from "./view-place.js";

/** The device mode: a phone (the narrow stack, #635), a tablet (a touch screen wide enough to
 * dock), or a desktop. */
export type DeviceMode = "desktop" | "tablet" | "phone";

export const deviceMode = ({ narrow, coarse }: { narrow: boolean; coarse: boolean }): DeviceMode =>
  narrow ? "phone" : coarse ? "tablet" : "desktop";

const keyOf = (runtime: string, mode: DeviceMode, dir: TextDirection) =>
  `statewalker.layout:${runtime}:${mode}${dir === "rtl" ? ":rtl" : ""}`;

/** In an application with places the arrangement is one place's, kept apart: one kept before there
 * were places is that of the first, and stays as it was for when there are none. */
const ofPlaces = (key: string) => `${key}:places`;

/** This browser's layouts, per runtime, mode and direction; nothing when storage is refused (a private
 * window), and the page then opens the default arrangement. */
export const layouts = {
  load(
    runtime: string,
    mode: DeviceMode,
    dir: TextDirection = "ltr",
    places = appPlaces.on,
  ): unknown {
    try {
      const key = keyOf(runtime, mode, dir);
      const kept = (at: string) => sessionStorage.getItem(at) ?? localStorage.getItem(at);
      const text = (places ? kept(ofPlaces(key)) : null) ?? kept(key);
      return text ? JSON.parse(text) : undefined;
    } catch {
      return undefined;
    }
  },
  save(
    runtime: string,
    mode: DeviceMode,
    layout: unknown,
    dir: TextDirection = "ltr",
    places = appPlaces.on,
  ): void {
    const text = JSON.stringify(layout);
    const key = keyOf(runtime, mode, dir);
    for (const storage of ["sessionStorage", "localStorage"] as const)
      try {
        globalThis[storage].setItem(places ? ofPlaces(key) : key, text);
      } catch {
        // storage refused or full: the layout is not remembered
      }
  },
  /** Forgets how this mode's views stand, and where the person moved those of a type. */
  forget(runtime: string, mode: DeviceMode, dir: TextDirection = "ltr"): void {
    const key = keyOf(runtime, mode, dir);
    for (const storage of ["sessionStorage", "localStorage"] as const)
      for (const kept of [key, ofPlaces(key), choicesKey(runtime, mode)])
        try {
          globalThis[storage].removeItem(kept);
        } catch {
          // storage refused: there was nothing kept
        }
  },
};

const choicesKey = (runtime: string, mode: DeviceMode) => `statewalker.places:${runtime}:${mode}`;

/** Where the person moved the views of a type, in this browser, per runtime and mode: a view type's
 * name to the zone chosen for it. Zones are logical, so both directions share them. */
export const choices = {
  load(runtime: string, mode: DeviceMode): Record<string, ChosenZone> {
    try {
      const saved = JSON.parse(localStorage.getItem(choicesKey(runtime, mode)) ?? "{}");
      return Object.fromEntries(
        Object.entries(saved ?? {}).filter(([, zone]) => CHOSEN_ZONES.includes(zone as ChosenZone)),
      ) as Record<string, ChosenZone>;
    } catch {
      return {};
    }
  },
  /** Remembers `zone` for a type, or forgets the type's (undefined). */
  save(runtime: string, mode: DeviceMode, type: string, zone: ChosenZone | undefined): void {
    const { [type]: _, ...rest } = this.load(runtime, mode);
    try {
      localStorage.setItem(
        choicesKey(runtime, mode),
        JSON.stringify(zone ? { ...rest, [type]: zone } : rest),
      );
    } catch {
      // storage refused or full: the choice is not remembered
    }
  },
};

// biome-ignore lint/suspicious/noExplicitAny: DockView's serialized layout, walked as JSON
type Json = any;

/** A DockView layout (`toJSON()`) with only the panels of `open` surfaces, its emptied groups,
 * branches and floating windows dropped; undefined when none is left. A view that shows an
 * embedded page (`embeds`) stays put in the document, also in a layout saved before it said so. */
export function pruneLayout(
  layout: Json,
  open: readonly string[],
  embeds: (id: string) => boolean = () => false,
): Json | undefined {
  if (!layout?.grid?.root || !layout.panels) return undefined;
  const keep = new Set(open);
  const groups = new Set<string>();
  const pruneGroup = (group: Json): Json | undefined => {
    const views = (group?.views ?? []).filter((v: string) => keep.has(v));
    if (!views.length) return undefined;
    groups.add(group.id);
    const activeView = views.includes(group.activeView) ? group.activeView : views[0];
    return { ...group, views, activeView };
  };
  const prune = (node: Json): Json | undefined => {
    if (node.type === "leaf") {
      const data = pruneGroup(node.data);
      return data && { ...node, data };
    }
    const data = (node.data ?? []).map(prune).filter(Boolean);
    return data.length ? { ...node, data } : undefined;
  };
  // a floating window holds one group (`data`) or a grid of its own
  const floating = (layout.floatingGroups ?? []).flatMap((window: Json) => {
    if (window.grid) {
      const root = prune(window.grid.root);
      return root ? [{ ...window, grid: { ...window.grid, root } }] : [];
    }
    const data = pruneGroup(window.data);
    return data ? [{ ...window, data }] : [];
  });
  const docked = prune(layout.grid.root);
  if (!docked && !floating.length) return undefined;
  // every view floats: the grid is there, empty
  const root = docked ?? { ...layout.grid.root, type: "branch", data: [] };
  const panels = Object.fromEntries(
    Object.entries(layout.panels as Record<string, Json>)
      .filter(([id]) => keep.has(id))
      .map(([id, panel]) => [id, embeds(id) ? { ...panel, renderer: "always" } : panel]),
  );
  const { activeGroup, floatingGroups: _, ...rest } = layout;
  return {
    ...rest,
    grid: { ...layout.grid, root },
    panels,
    ...(floating.length ? { floatingGroups: floating } : {}),
    ...(groups.has(activeGroup) ? { activeGroup } : {}),
  };
}

/** The phone's tab in front after the surfaces change from `seen` to `ids`: on the first ones
 * (`seen` empty), the tab `saved` in front if still open, else the last surface opened outside
 * the application's `layout` (not home; a Guest's Invite), else the layout's first view
 * (statewalker-platform#342); later, the last surface opened (not home); else the one in front
 * if still open; else home, else the first. */
export function stackFront({
  ids,
  seen,
  active,
  home,
  saved,
  layout = [],
  behind = () => false,
}: {
  ids: readonly string[];
  seen: readonly string[];
  active: string;
  home: string;
  saved?: string | undefined;
  /** The surfaces the application's layout opened, in its order. */
  layout?: readonly string[];
  /** Whether a view opens behind: another page of the person's may have opened it by itself. */
  behind?: (id: string) => boolean;
}): string {
  if (!seen.length && saved && ids.includes(saved)) return saved;
  if (!seen.length && layout.length) {
    const outside = ids.filter((id) => !layout.includes(id) && id !== home && !behind(id)).at(-1);
    const lead = layout.find((id) => ids.includes(id));
    if (outside ?? lead) return (outside ?? lead) as string;
  }
  const last = ids.filter((id) => !seen.includes(id) && id !== home && !behind(id)).at(-1);
  if (last) return last;
  if (ids.includes(active)) return active;
  return ids.includes(home) ? home : (ids[0] ?? home);
}

/** A panel on the dock, as `placeOf` reads it: its zone, and the main area's group it is in. */
export interface PlacedPanel {
  id: string;
  zone: NonNullable<SurfaceInfo["zone"]>;
  group?: string | undefined;
}

/** Where DockView adds a panel (`addPanel`'s `position`), from its zone, its group, the panels on
 * the dock and the page's direction. The editors are the main views of no group. `side`: at the
 * editors' start (home, or the first); `aside`: at the editors' end (or home's); `below`: under the
 * editors. The next ones of each are its tabs, so one shows at a time and the centre gives way to
 * one column; a view of a group (statewalker-platform#356): within the group, else split
 * off in its direction from the group it names or the editors; another main view: within the
 * editors, else at home's end. The start is the left, or the right under right-to-left; a
 * group's `"end"` (and the old `"right"`, read as `"end"`) the other side. */
export function placeOf(
  id: string,
  zone: NonNullable<SurfaceInfo["zone"]>,
  group: SurfaceGroup | undefined,
  panels: readonly PlacedPanel[],
  homeId: string | undefined,
  dir: TextDirection = "ltr",
): { referencePanel: string; direction: "left" | "right" | "below" | "within" } | undefined {
  const start = dir === "rtl" ? "right" : "left";
  const end = dir === "rtl" ? "left" : "right";
  const editor = panels.find((p) => p.zone === "main" && !p.group);
  const home = homeId ? panels.find((p) => p.id === homeId) : undefined;
  if (zone === "side") {
    const mate = panels.findLast((p) => p.zone === "side" && p.id !== id);
    if (mate) return { referencePanel: mate.id, direction: "within" };
    return editor && { referencePanel: editor.id, direction: start };
  }
  if (zone === "aside" || zone === "below") {
    const mate = panels.findLast((p) => p.zone === zone);
    if (mate) return { referencePanel: mate.id, direction: "within" };
    if (zone === "below") return editor && { referencePanel: editor.id, direction: "below" };
    const ref = editor ?? home;
    return ref && { referencePanel: ref.id, direction: end };
  }
  if (group) {
    const mate = panels.find((p) => p.group === group.id);
    if (mate) return { referencePanel: mate.id, direction: "within" };
    const from = group.from ? panels.find((p) => p.group === group.from) : undefined;
    const ref = from ?? editor ?? home;
    const split = group.direction === "below" ? "below" : end;
    return ref && { referencePanel: ref.id, direction: from || editor ? split : end };
  }
  if (editor) return { referencePanel: editor.id, direction: "within" };
  return home && { referencePanel: home.id, direction: end };
}

/** Where a panel goes when `placeOf` finds no view to go by, so never a tab of whichever group is
 * in front (which may float): with the views of its zone, else at the zone's side of the dock; a
 * main view next to the side columns. */
export function edgeOf(
  zone: NonNullable<SurfaceInfo["zone"]>,
  panels: readonly PlacedPanel[],
  dir: TextDirection = "ltr",
): { referencePanel: string; direction: "within" } | { direction: "left" | "right" | "below" } {
  const mate = zone === "side" ? undefined : panels.findLast((p) => p.zone === zone);
  if (mate) return { referencePanel: mate.id, direction: "within" };
  if (zone === "below") return { direction: "below" };
  const atStart =
    zone === "side" ||
    (zone === "main" &&
      panels.some((p) => p.zone === "aside") &&
      !panels.some((p) => p.zone === "side"));
  return { direction: atStart === (dir === "ltr") ? "left" : "right" };
}
