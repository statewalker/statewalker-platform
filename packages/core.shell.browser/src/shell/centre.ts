// The centre of the dock, there whatever is open: a page of its own (`CENTRE`), behind the documents,
// holds its place while no document does. The columns at its sides and what is
// below keep their sizes as documents come and go, and the first one opens where the next will.

import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import type { TextDirection } from "./direction.js";
import { type PanelParams, zoneOf } from "./dock.js";
import { CENTRE } from "./panel.js";

const docked = (group: DockviewGroupPanel) => group.api.location.type === "grid";
const isView = (panel: IDockviewPanel) => panel.id !== CENTRE;

/** Where the page is put when it is missing: behind the views of the centre, else between the
 * columns. */
function placeOfCentre(api: DockviewApi, dir: TextDirection) {
  const at = (zone: string) =>
    api.panels.find((p) => isView(p) && docked(p.group) && zoneOf(p) === zone);
  const within = at("main");
  if (within) return { position: { referencePanel: within.id }, inactive: true };
  const [side, aside, below] = [at("side"), at("aside"), at("below")];
  const [start, end] = dir === "ltr" ? (["left", "right"] as const) : (["right", "left"] as const);
  if (side) return { position: { referencePanel: side.id, direction: end } };
  if (aside) return { position: { referencePanel: aside.id, direction: start } };
  if (below) return { position: { referencePanel: below.id, direction: "above" as const } };
  // an edge of the dock, never the window in front
  return api.groups.length ? { position: { direction: end } } : {};
}

/** Puts the page in the centre, once: where a document is, unless its own group is the only one. */
export function keepCentre(api: DockviewApi, dir: TextDirection): void {
  const panel = api.getPanel(CENTRE);
  if (panel) {
    const alone = panel.group.panels.length === 1;
    const elsewhere = api.panels.some(
      (p) => isView(p) && docked(p.group) && p.group !== panel.group && zoneOf(p) === "main",
    );
    if (docked(panel.group) && !(alone && elsewhere)) return;
    panel.api.close();
  }
  api.addPanel<PanelParams>({
    id: CENTRE,
    component: "centre",
    tabComponent: "centre",
    title: "",
    params: { surfaceId: CENTRE, zone: "main" },
    ...placeOfCentre(api, dir),
  });
}
