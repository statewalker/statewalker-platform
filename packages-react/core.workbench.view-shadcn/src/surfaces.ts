// What the fragments' client halves tell the page of their surfaces (core.kernel/client's `SurfaceInfo`:
// titles, icons, where they go) and the menu items only a page runs (`PageItem`), so the page
// names no fragment's views (statewalker/statewalker-root#836, ADR minimal-core).

import type { PageItem, PageTranslate, SurfaceInfo } from "@statewalker/core.kernel/client";

const surfaces: SurfaceInfo[] = [];
const items = new Map<string, PageItem[]>();
/** The dock areas the application's layout gives its views (statewalker-platform#340). */
const placed = new Map<string, NonNullable<SurfaceInfo["zone"]>>();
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
  place(surfaceId: string, zone: NonNullable<SurfaceInfo["zone"]>): void {
    placed.set(surfaceId, zone);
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
  /** The id of the page's home view, if a client half named one. */
  home(): string | undefined {
    const home = surfaces.find((s) => s.home && typeof s.match === "string");
    return typeof home?.match === "string" ? home.match : undefined;
  },
  title(surfaceId: string, model: unknown, t: PageTranslate): string | undefined {
    const title = this.info(surfaceId)?.title;
    if (!title) return undefined;
    return typeof title === "function" ? title(surfaceId, model, t) : t(...title);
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
