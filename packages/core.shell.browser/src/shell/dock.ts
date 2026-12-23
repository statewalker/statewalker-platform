// Where a view goes on the page's dock (statewalker/statewalker-root#1059): where the application's
// layout puts it, else its view type's `place`, else its client half's zone, else the centre.

import type { ClientStub } from "@statewalker/webrun-views";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { TextDirection } from "./direction.js";
import { edgeOf, placeOf } from "./layouts.js";
import { pageSurfaces } from "./surfaces.js";
import { type MetPlace, meetPlace } from "./view-place.js";

/** What a docked panel is to the views opened after it: `beside`, one its view type's `place` put
 * next to another view, so no zone's own; else its zone. Kept in the panel's `params`, so in the
 * saved arrangement. */
export type PanelZone = "main" | "side" | "aside" | "settings" | "beside";
export interface PanelParams {
  surfaceId: string;
  zone?: PanelZone;
}
export const zoneOf = (panel: {
  id: string;
  params?: Partial<PanelParams> | undefined;
}): PanelZone => panel.params?.zone ?? pageSurfaces.zone(panel.id);

/** What a view placed at `met` is to the views opened after it (`PanelZone`): a tab is what the
 * view it joins is. */
function panelZoneOf(met: MetPlace, api: DockviewApi): PanelZone | undefined {
  if (met.kind === "zone") return met.zone;
  if (met.kind === "floating") return undefined;
  const mate = met.direction === "within" ? api.getPanel(met.referencePanel) : undefined;
  return mate ? zoneOf(mate) : "beside";
}

/** Where a view goes on the dock. */
export interface Spot {
  floating?: Pick<Extract<MetPlace, { kind: "floating" }>, "width" | "height" | "position">;
  /** Next to a panel, or at a side of the dock; undefined when it is the first. */
  position?:
    | {
        referencePanel: string;
        direction: "left" | "right" | "above" | "below" | "within";
      }
    | { direction: "left" | "right" };
  /** Kept in the panel's `params` when it isn't its surface's own zone. */
  zone?: PanelZone | undefined;
  width?: number | undefined;
  height?: number | undefined;
  /** Whether an editor is docked. */
  editor: boolean;
}

/** Where the view `id` goes among the other panels. `recent`: the panels, the last in front
 * first. */
export function spotFor(
  api: DockviewApi,
  client: Pick<ClientStub, "model">,
  dir: TextDirection,
  recent: readonly string[],
  id: string,
): Spot {
  const homeId = pageSurfaces.home();
  const info = pageSurfaces.info(id);
  const front = (panel: string) => {
    const at = recent.indexOf(panel);
    return at < 0 ? recent.length : at;
  };
  const others = api.panels.filter((p) => p.id !== id);
  const met = meetPlace(
    pageSurfaces.layoutZone(id) ? [] : pageSurfaces.places(client.model(id)),
    [...others]
      .sort((a, b) => front(a.id) - front(b.id))
      .map((p) => ({
        id: p.id,
        type: pageSurfaces.type(client.model(p.id)),
        floating: p.group.api.location.type === "floating",
      })),
    dir,
  );
  // a floating window is no place to open a view in: only the docked panels are references
  const placed = others.flatMap((p) => {
    const zone = zoneOf(p);
    if (p.group.api.location.type !== "grid" || zone === "beside") return [];
    // one its type put in the centre is there, not in its client half's group
    const group =
      zone === "main" && !p.params?.zone ? pageSurfaces.info(p.id)?.group?.id : undefined;
    return [{ id: p.id, zone, group }];
  });
  const editor = placed.some((p) => p.zone === "main" && !p.group);
  if (met?.kind === "floating") {
    const { width, height, position } = met;
    return { floating: { width, height, position }, editor };
  }
  if (met?.kind === "beside") {
    const { referencePanel, direction, width, height } = met;
    const zone = panelZoneOf(met, api);
    return { position: { referencePanel, direction }, zone, width, height, editor };
  }
  const zone = met?.zone ?? pageSurfaces.zone(id);
  const group = zone === "main" && !met ? info?.group : undefined;
  const position =
    placeOf(id, zone, group, placed, homeId, dir) ??
    (others.length ? edgeOf(zone, placed, dir) : undefined);
  return {
    ...(position ? { position } : {}),
    ...(met ? { zone } : {}),
    width: met?.width ?? (zone === "aside" ? info?.width : undefined),
    height: met?.height,
    editor,
  };
}

/** The views that open together, in the order they are placed: one that goes beside another comes
 * after it. */
export function placingOrder(ids: readonly string[], client: Pick<ClientStub, "model">): string[] {
  const after = (id: string) => pageSurfaces.places(client.model(id)).some((p) => "beside" in p);
  return [...ids.filter((id) => !after(id)), ...ids.filter(after)];
}

/** Gives a panel's own group the size its spot asks for; a group it joined keeps its own. */
export function sizeTo(
  panel: IDockviewPanel | undefined,
  { floating, width, height }: Pick<Spot, "floating" | "width" | "height">,
) {
  if (!panel || floating || panel.group.panels.length > 1 || !(width || height)) return;
  panel.group.api.setSize({ ...(width ? { width } : {}), ...(height ? { height } : {}) });
}
