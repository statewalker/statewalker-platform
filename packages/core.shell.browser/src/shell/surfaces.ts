// What the fragments' client halves tell the page of their surfaces (core.sdk/client's `SurfaceInfo`:
// titles, icons, where they go) and the menu items only a page runs (`PageItem`), so the page
// names no fragment's views (statewalker/statewalker-root#836, ADR minimal-core). A surface no
// client half names takes its tab's title and icon from its view type, which the hub sends in the
// surface's data model at `/surface` (statewalker/statewalker-root#1007): an A2UI-only fragment
// needs no client half.

import type {
  DrawThumbnail,
  PageItem,
  PageTranslate,
  SurfaceInfo,
} from "@statewalker/core.sdk/client";
import { connectionViewOf, type ViewPlace } from "@statewalker/core.sdk/views";

import { appPlaces } from "./app-places.js";

/** Whether `id` is this page's own connection view (`<view>@<client>`: its state of a view it
 * shows, the explorer's window of rows; statewalker/statewalker-root#909): its view is a surface
 * the page has (`has`), and its client is this page's id (`clientId`), alone or under its user
 * (`<user>/<clientId>`). Such a surface is read by its view's components, never a panel. An id
 * that merely holds an `@` (an editor of `logo@2x.png`) is not one. */
export function isOwnConnectionView(
  id: string,
  clientId: string,
  has: (surfaceId: string) => boolean,
): boolean {
  const view = connectionViewOf(id);
  if (!view || !clientId || !has(view.of)) return false;
  return view.client === clientId || view.client.endsWith(`/${clientId}`);
}

/** What the hub sent with a surface (core.host's `SurfaceTab`): its view type, the type's title,
 * translated, and icon, where it would like to open, and the slot it is shown in. */
function tabOf(model: unknown):
  | {
      type?: unknown;
      title?: unknown;
      icon?: unknown;
      place?: unknown;
      in?: unknown;
      filled?: unknown;
      by?: unknown;
    }
  | undefined {
  const tab = (model as { surface?: unknown } | undefined)?.surface;
  return tab && typeof tab === "object" ? tab : undefined;
}

const surfaces: SurfaceInfo[] = [];
const items = new Map<string, PageItem[]>();
/** The dock areas the application's layout gives its views (statewalker-platform#340). */
const placed = new Map<string, NonNullable<SurfaceInfo["zone"]>>();
/** The places it gives them in place of an area (`LayoutView.place`). */
const wished = new Map<string, readonly ViewPlace[]>();
/** The surfaces it lists in the assistant's column. */
const listing = new Set<string>();
/** The surfaces the application's layout opened, in its order (the phone's first tab in front). */
let laidOut: readonly string[] = [];

export const pageSurfaces = {
  add(info: SurfaceInfo): void {
    surfaces.push(info);
  },
  /** The first description that matches `surfaceId`. */
  info(surfaceId: string): SurfaceInfo | undefined {
    return surfaces.find((s) =>
      typeof s.match === "string" ? s.match === surfaceId : s.match(surfaceId),
    );
  },
  /** Places a surface in a dock area, over what its client half declares (an application's
   * layout). */
  place(surfaceId: string, at: NonNullable<SurfaceInfo["zone"]> | readonly ViewPlace[]): void {
    if (typeof at === "string") placed.set(surfaceId, at);
    else wished.set(surfaceId, at);
  },
  /** Lists a surface in the assistant's column, not among the page's panels. */
  list(surfaceId: string): void {
    listing.add(surfaceId);
  },
  /** Whether a surface is listed there. */
  inColumn: (surfaceId: string): boolean => listing.has(surfaceId),
  /** The dock area the application's layout gave a surface, if any. */
  layoutZone(surfaceId: string): NonNullable<SurfaceInfo["zone"]> | undefined {
    return placed.get(surfaceId);
  },
  /** The places the application's layout gave a surface, if any. */
  layoutPlaces(surfaceId: string): readonly ViewPlace[] | undefined {
    return wished.get(surfaceId);
  },
  /** A surface's view type (`/surface`), once its data model arrived. */
  type(model: unknown): string | undefined {
    const type = tabOf(model)?.type;
    return typeof type === "string" ? type : undefined;
  },
  /** The command that opened a surface, when a place of the application names it (`/surface`). */
  by(model: unknown): string | undefined {
    const by = tabOf(model)?.by;
    return typeof by === "string" ? by : undefined;
  },
  /** Where a surface's view type would like its views to open, in order (`/surface`). */
  places(model: unknown): readonly ViewPlace[] {
    const places = tabOf(model)?.place;
    return Array.isArray(places) ? places : [];
  },
  /** Where a surface would like to open, in order: the layout's places, then its view type's; none
   * when the layout gives it an area. */
  wishes(surfaceId: string, model: unknown): readonly ViewPlace[] {
    if (placed.has(surfaceId)) return [];
    return [
      ...(wished.get(surfaceId) ?? []),
      ...appPlaces.wishes(this.by(model)),
      ...this.places(model),
    ];
  },
  /** The slot of another view a surface is shown in (`/surface`): drawn there, never a panel. */
  slot(
    model: unknown,
  ): { view?: string | null; slot?: string; order?: number; one?: boolean } | undefined {
    const at = tabOf(model)?.in;
    return at && typeof at === "object" ? at : undefined;
  },
  /** What fragments show in a surface's slots (`/surface`). */
  filled(model: unknown): readonly { slot?: string; name: string; title: string }[] {
    const filled = tabOf(model)?.filled;
    return Array.isArray(filled) ? filled : [];
  },
  /** The outermost view a surface is in: itself, when it is in no slot. */
  outermost(surfaceId: string, model: (surfaceId: string) => unknown): string {
    const seen = new Set<string>();
    let id = surfaceId;
    for (let at = this.slot(model(id)); at?.view && !seen.has(id); at = this.slot(model(id))) {
      seen.add(id);
      id = at.view;
    }
    return id;
  },
  /** Records the surfaces the application's layout opened, in its order. */
  laidOut(ids?: readonly string[]): readonly string[] {
    if (ids) laidOut = [...ids];
    return laidOut;
  },
  /** Where a surface goes: the layout's area, else its client half's, else `main`. */
  zone(surfaceId: string): NonNullable<SurfaceInfo["zone"]> {
    return placed.get(surfaceId) ?? this.info(surfaceId)?.zone ?? "main";
  },
  /** The id of the page's home view, if a client half named one: by its id, or as the one of the
   * page's views that it matches (a member's own). */
  home(): string | undefined {
    const match = surfaces.find((s) => s.home)?.match;
    return typeof match === "function" ? pageSurfaces.open().find(match) : match;
  },
  /** The ids of the page's views, once it runs. */
  open: (): readonly string[] => [],
  /** A tab's title: what its client half says, else its view type's (`/surface`). */
  title(surfaceId: string, model: unknown, t: PageTranslate): string | undefined {
    const title = this.info(surfaceId)?.title;
    if (title) return typeof title === "function" ? title(surfaceId, model, t) : t(...title);
    const typed = tabOf(model)?.title;
    return typeof typed === "string" ? typed : undefined;
  },
  /** A tab's icon: what its client half says, else its view type's (`/surface`). */
  icon(surfaceId: string, model: unknown): string | undefined {
    const icon = this.info(surfaceId)?.icon;
    if (icon) return icon;
    const typed = tabOf(model)?.icon;
    return typeof typed === "string" ? typed : undefined;
  },
};

export const pageItems = {
  add(menu: string, more: readonly PageItem[]): void {
    items.set(menu, [...(items.get(menu) ?? []), ...more]);
  },
  /** The items of every menu this page offers. */
  all(): Record<string, PageItem[]> {
    return Object.fromEntries(
      [...items].map(([menu, list]) => [menu, list.filter((i) => i.available?.() ?? true)]),
    );
  },
};

const thumbnails = new Map<string, DrawThumbnail>();

/** What client halves draw small pictures of files with, by MIME type. */
export const pageThumbnails = {
  add(mime: string, draw: DrawThumbnail): void {
    thumbnails.set(mime, draw);
  },
  of: (mime: string): DrawThumbnail | undefined => thumbnails.get(mime),
};
