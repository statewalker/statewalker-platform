// What the fragments' client halves tell the page of their surfaces (core.kernel/client's `SurfaceInfo`:
// titles, icons, where they go) and the menu items only a page runs (`PageItem`), so the page
// names no fragment's views (statewalker/statewalker-root#836, ADR minimal-core).

import type { PageItem, PageTranslate, SurfaceInfo } from "@statewalker/core.kernel/client";

const surfaces: SurfaceInfo[] = [];
const items = new Map<string, PageItem[]>();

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
