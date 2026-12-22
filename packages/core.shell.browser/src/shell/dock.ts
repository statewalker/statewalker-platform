// Where a view goes on the page's dock, and how one already open moves there
// (statewalker/statewalker-root#1059, #1060): the person's choice, the application's layout, the view
// type's `place`, the client half's zone, the centre, in that order.

import type { ClientStub } from "@statewalker/webrun-views";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { TextDirection } from "./direction.js";
import { placeOf } from "./layouts.js";
import { pageSurfaces } from "./surfaces.js";
import { type ChosenZone, chosenPlace, type MetPlace, meetPlace } from "./view-place.js";

/** What a docked panel is to the views opened after it: `beside`, one its view type's `place` put
 * next to another view, so no zone's own; else its zone. Kept in the panel's `params`, so in the
 * saved arrangement. */
type PanelZone = "main" | "side" | "aside" | "settings" | "beside";
interface PanelParams {
  surfaceId: string;
  zone?: PanelZone;
}
const zoneOf = (panel: { id: string; params?: Partial<PanelParams> | undefined }): PanelZone =>
  panel.params?.zone ?? pageSurfaces.zone(panel.id);

/** What a view placed at `met` is to the views opened after it (`PanelZone`): a tab is what the
 * view it joins is. */
function panelZoneOf(met: MetPlace, api: DockviewApi): PanelZone | undefined {
  if (met.kind === "zone") return met.zone;
  if (met.kind === "floating") return undefined;
  const mate = met.direction === "within" ? api.getPanel(met.referencePanel) : undefined;
  return mate ? zoneOf(mate) : "beside";
}

/** A side column's width when a person moves a view there and nothing says its width. */
const COLUMN_WIDTH = 320;

type Direction = "left" | "right" | "above" | "below" | "within";

/** Where a view goes on the dock. */
export interface Spot {
  floating?: {
    width: number;
    height: number;
    position: Extract<MetPlace, { kind: "floating" }>["position"];
  };
  /** Next to a panel, or at an edge of the dock; undefined leaves it to DockView. */
  position?: { referencePanel: string; direction: Direction } | { direction: "left" | "right" };
  /** Kept in the panel's `params` when it isn't its surface's own zone. */
  zone?: PanelZone | undefined;
  width?: number | undefined;
  height?: number | undefined;
  /** Whether an editor is docked. */
  editor: boolean;
}

/** Where the view `id` goes among the other panels: where the person `chose`, else the
 * application's layout, else its view type's `place`, else its client half's zone, else the centre.
 * `recent`: the panels, the last in front first. */
export function spotFor(
  api: DockviewApi,
  client: Pick<ClientStub, "model">,
  dir: TextDirection,
  recent: readonly string[],
  id: string,
  chosen: ChosenZone | undefined,
): Spot {
  const homeId = pageSurfaces.home();
  const info = pageSurfaces.info(id);
  const wishes = pageSurfaces.places(client.model(id));
  const front = (panel: string) => {
    const at = recent.indexOf(panel);
    return at < 0 ? recent.length : at;
  };
  const others = api.panels.filter((p) => p.id !== id);
  const met = meetPlace(
    chosen ? [chosenPlace(chosen, wishes)] : pageSurfaces.layoutZone(id) ? [] : wishes,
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
    // one placed in the centre by its type or the person is there, not in its client half's group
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
    return {
      position: { referencePanel, direction },
      zone: panelZoneOf(met, api),
      width,
      height,
      editor,
    };
  }
  const zone = met?.zone ?? pageSurfaces.zone(id);
  // a view moved to the end joins the column there, if any
  const column = chosen === "aside" ? placed.find((p) => p.zone === "aside") : undefined;
  let position: Spot["position"] = column
    ? { referencePanel: column.id, direction: "within" }
    : placeOf(id, zone, zone === "main" && !met ? info?.group : undefined, placed, homeId, dir);
  // no docked view to go by: a group of its own, not a tab of whichever is in front
  if (!position && others.length && (chosen || !placed.length)) {
    const start = zone === "side" || (zone === "main" && placed.some((p) => p.zone === "aside"));
    position = { direction: start === (dir === "ltr") ? "left" : "right" };
  }
  const fallback = chosen && zone !== "main" ? COLUMN_WIDTH : undefined;
  const width =
    met?.width ?? (zone === "aside" || chosen === "side" ? info?.width : undefined) ?? fallback;
  return {
    ...(position ? { position } : {}),
    ...(met ? { zone } : {}),
    width,
    height: met?.height,
    editor,
  };
}

/** Gives a panel's own group the size its spot asks for; a group it joined keeps its own. */
export function sizeTo(panel: IDockviewPanel | undefined, { floating, width, height }: Spot) {
  if (!panel || floating || panel.group.panels.length > 1 || !(width || height)) return;
  panel.group.api.setSize({ ...(width ? { width } : {}), ...(height ? { height } : {}) });
}

/** Moves an open panel to `spot`. It is never removed, so its view doesn't close. */
export function moveTo(api: DockviewApi, panel: IDockviewPanel, spot: Spot, dir: TextDirection) {
  panel.api.updateParameters({ zone: spot.zone });
  const floats = panel.group.api.location.type === "floating";
  const { position } = spot;
  if (spot.floating) api.addFloatingGroup(panel, spot.floating);
  else if (position && "referencePanel" in position) {
    const group = api.getPanel(position.referencePanel)?.group;
    const at = {
      above: "top",
      below: "bottom",
      within: "center",
      left: "left",
      right: "right",
    } as const;
    if (group && !(group === panel.group && position.direction === "within"))
      panel.api.moveTo({ group, position: at[position.direction] });
  } else if (position || floats) {
    const direction = position?.direction ?? (dir === "ltr" ? "right" : "left");
    panel.api.moveTo({ group: api.addGroup({ direction }) });
  }
  sizeTo(panel, spot);
  panel.api.setActive();
}
