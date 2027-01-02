// Where a view goes on the page's dock, and how one already open moves there
// (statewalker/statewalker-root#1059, #1060): where the person moved the views of its type, else
// where the application's layout puts it, else its view type's `place`, else its client half's zone,
// else the centre.

import { isEditor } from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { TextDirection } from "./direction.js";
import { choices, type DeviceMode, edgeOf, placeOf } from "./layouts.js";
import { CENTRE } from "./panel.js";
import { pageSurfaces } from "./surfaces.js";
import { type ChosenZone, chosenPlace, type MetPlace, meetPlace } from "./view-place.js";
import { writtenIn } from "./writing.js";

/** What a docked panel is to the views opened after it: `beside`, one its view type's `place` put
 * next to another view, so no zone's own; else its zone. Kept in the panel's `params`, so in the
 * saved arrangement. */
export type PanelZone = "main" | "side" | "aside" | "below" | "settings" | "beside";
export interface PanelParams {
  surfaceId: string;
  zone?: PanelZone;
}
type Panel = { id: string; params?: Partial<PanelParams> | undefined };
/** The view a panel shows: a file's tab has an id of its own. */
export const viewIn = (panel: Panel): string => panel.params?.surfaceId ?? panel.id;
export const zoneOf = (panel: Panel): PanelZone =>
  panel.params?.zone ?? pageSurfaces.zone(viewIn(panel));

/** Whether a panel stood in the centre, or in a window of its own, in the arrangement `kept` (DockView's
 * `toJSON()`); undefined for one that it does not hold. */
export function stoodCentred(kept: unknown): (id: string) => boolean | undefined {
  const { panels, floatingGroups } = (kept ?? {}) as {
    panels?: Record<string, Panel>;
    floatingGroups?: unknown;
  };
  const windows = JSON.stringify(floatingGroups ?? []);
  return (id) => {
    const panel = panels?.[id];
    return panel && (zoneOf(panel) === "main" || windows.includes(JSON.stringify(id)));
  };
}

/** Whether a view is worked in (the Outline and the toolbox follow it): it is in the centre. A
 * window over the others (the help) is beside the work, unless it shows a file. */
export const isWorkedIn = (panel: IDockviewPanel): boolean =>
  zoneOf(panel) === "main" &&
  (panel.group.api.location.type !== "floating" || isEditor(viewIn(panel)));

/** The view worked in on a dock just drawn from a saved arrangement: the one in front in the
 * centre, the latest of `recent` when several are; the dock itself names only its active panel,
 * which may be at a side. */
export function workedIn(api: DockviewApi, recent: readonly string[]): string | undefined {
  const shown = api.groups.flatMap(({ activePanel }) =>
    activePanel && isWorkedIn(activePanel) ? [activePanel.id] : [],
  );
  return recent.find((id) => shown.includes(id)) ?? shown[0];
}

/** What a view placed at `met` is to the views opened after it (`PanelZone`): a tab is what the
 * view it joins is. */
function panelZoneOf(met: MetPlace, api: DockviewApi): PanelZone | undefined {
  if (met.kind === "zone") return met.zone;
  if (met.kind === "floating") return undefined;
  const mate = met.direction === "within" ? api.getPanel(met.referencePanel) : undefined;
  return mate ? zoneOf(mate) : "beside";
}

/** A side column's width when nothing says it. */
const COLUMN_WIDTH = 320;
/** The height of the views under the centre when nothing says it. */
const BELOW_HEIGHT = 240;

/** Where a view goes on the dock. */
export interface Spot {
  floating?: Pick<Extract<MetPlace, { kind: "floating" }>, "width" | "height" | "position">;
  /** Next to a panel, or at a side of the dock; undefined when it is the first. */
  position?:
    | {
        referencePanel: string;
        direction: "left" | "right" | "above" | "below" | "within";
      }
    | { direction: "left" | "right" | "below" };
  /** Kept in the panel's `params` when it isn't its surface's own zone. */
  zone?: PanelZone | undefined;
  width?: number | undefined;
  height?: number | undefined;
  /** Whether an editor is docked. */
  editor: boolean;
}

/** Where the panel `id` goes among the others, to show the view `surfaceId` (by default the one it is
 * named after). `recent`: the panels, the last in front first; `chosen`: the zone the person chose
 * for it. */
export function spotFor(
  api: DockviewApi,
  client: Pick<ClientStub, "model">,
  dir: TextDirection,
  recent: readonly string[],
  id: string,
  chosen?: ChosenZone,
  surfaceId = id,
): Spot {
  const homeId = pageSurfaces.home();
  const info = pageSurfaces.info(surfaceId);
  const wishes = pageSurfaces.places(client.model(surfaceId));
  const front = (panel: string) => {
    const at = recent.indexOf(panel);
    return at < 0 ? recent.length : at;
  };
  const others = api.panels.filter((p) => p.id !== id);
  const met = meetPlace(
    chosen
      ? [chosenPlace(chosen, wishes)]
      : pageSurfaces.wishes(surfaceId, client.model(surfaceId)),
    [...others]
      .sort((a, b) => front(a.id) - front(b.id))
      .map((p) => ({
        id: p.id,
        type: pageSurfaces.type(client.model(viewIn(p))),
        floating: p.group.api.location.type === "floating",
      })),
    dir,
  );
  // a floating window is no place to open a view in: only the docked panels are references
  const placed = others.flatMap((p) => {
    const zone = zoneOf(p);
    if (p.group.api.location.type !== "grid" || zone === "beside") return [];
    // one its type or the person put in the centre is there, not in its client half's group
    // the page of an empty centre counts as what it is behind: a debugger's panels are no place for
    // the editors
    const named = p.id === CENTRE ? p.group.panels.find((other) => other !== p) : p;
    const group =
      zone === "main" && named && (named !== p || !p.params?.zone)
        ? pageSurfaces.info(viewIn(named))?.group?.id
        : undefined;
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
  const zone = met?.zone ?? pageSurfaces.zone(surfaceId);
  const group = zone === "main" && !met ? info?.group : undefined;
  // the first view of the centre takes its place, whatever its group
  const empty = placed.every((p) => p.zone !== "main" || p.id === CENTRE);
  const centre = zone === "main" && empty && placed.find((p) => p.id === CENTRE);
  const position: Spot["position"] =
    (centre && { referencePanel: centre.id, direction: "within" }) ||
    placeOf(id, zone, group, placed, homeId, dir) ||
    (others.length ? edgeOf(zone, placed, dir) : undefined);
  return {
    ...(position ? { position } : {}),
    ...(met ? { zone } : {}),
    width:
      met?.width ??
      (zone === "aside" || zone === "side" ? info?.width : undefined) ??
      // a column at the end takes no half of the editors' width
      (zone === "aside" || zone === "side" ? COLUMN_WIDTH : undefined),
    height: met?.height ?? (zone === "below" ? BELOW_HEIGHT : undefined),
    editor,
  };
}

/** The docked panel of a view that is one of a pair (`SurfaceInfo.opposite`), if it is one. */
const paneOf = (api: DockviewApi, id: string | undefined): IDockviewPanel | undefined => {
  const panel = id && pageSurfaces.info(id)?.opposite ? api.getPanel(id) : undefined;
  return panel?.group.api.location.type === "grid" ? panel : undefined;
};

/** The pane last used, of `recent` (the panels, the last in front first), else the one there is. */
export const lastPane = (api: DockviewApi, recent: readonly string[]): string | undefined =>
  [...recent, ...api.panels.map((p) => p.id)].find((id) => paneOf(api, id));

/** The panel by which the side opposite the pane `id` is known: the other pane, else a file opened
 * from this one (`opener`), else any other file of the centre (opened from the explorer), docked in
 * another group than this one. */
export function oppositeOf(
  api: DockviewApi,
  id: string,
  opener: (panelId: string) => string | undefined,
): IDockviewPanel | undefined {
  const pane = paneOf(api, id);
  if (!pane) return undefined;
  const other = paneOf(api, pageSurfaces.info(id)?.opposite);
  const files = api.panels.filter((p) => isEditor(viewIn(p)) && zoneOf(p) === "main");
  return [other, ...files.filter((p) => opener(p.id) === id), ...files].find(
    (p) => p && p.group !== pane.group && p.group.api.location.type === "grid",
  );
}

/** Where a file opened from the pane `id` goes: over the opposite one, else, when it is closed or a
 * tab of the same group, on that side of this one. */
export function spotOpposite(
  api: DockviewApi,
  id: string,
  opener: (panelId: string) => string | undefined,
  dir: TextDirection,
): NonNullable<Spot["position"]> | undefined {
  if (!paneOf(api, id)) return undefined;
  const there = oppositeOf(api, id, opener);
  if (there) return { referencePanel: there.id, direction: "within" };
  // the pane of a group of its own is the second one, at the end
  const atEnd = !pageSurfaces.info(id)?.group;
  return { referencePanel: id, direction: atEnd === (dir === "ltr") ? "right" : "left" };
}

/** The views that open together, in the order they are placed: one that goes beside another comes
 * after it. */
export function placingOrder(ids: readonly string[], client: Pick<ClientStub, "model">): string[] {
  const after = (id: string) =>
    pageSurfaces.wishes(id, client.model(id)).some((p) => "beside" in p);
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

/** Whether a view opens behind those of the group it joins: the application's layout made it a tab
 * of one that opens with it (`fresh`), which stays in front, or the person writes in this group. */
export function opensBehind(
  api: DockviewApi,
  surfaceId: string,
  { position, floating }: Pick<Spot, "position" | "floating">,
  fresh: readonly string[],
): boolean {
  if (floating) return false;
  const writes = api.getPanel(writtenIn() ?? "")?.group;
  // a panel without a position joins the group in front
  if (!position) return !!writes && writes === api.activeGroup;
  if (!("referencePanel" in position) || position.direction !== "within") return false;
  if (writes && writes === api.getPanel(position.referencePanel)?.group) return true;
  const wished = pageSurfaces.layoutPlaces(surfaceId)?.some((p) => "beside" in p);
  return (
    !!wished && !!api.getPanel(position.referencePanel) && fresh.includes(position.referencePanel)
  );
}

/** Gives columns at the sides their widths. The last one of a row takes what the others leave when
 * they are sized: from the left to the right, so that the centre does. */
function sizeColumns(columns: { panel: IDockviewPanel; width: number }[], dir: TextDirection) {
  const first = dir === "ltr" ? "side" : "aside";
  const at = ({ panel }: { panel: IDockviewPanel }) => (zoneOf(panel) === first ? 0 : 1);
  for (const { panel, width } of columns.sort((a, b) => at(a) - at(b)))
    panel.group.api.setSize({ width });
}
const columnsOf = (api: DockviewApi) =>
  api.panels.filter(
    (p) => p.group.api.location.type === "grid" && ["side", "aside"].includes(zoneOf(p) ?? ""),
  );

/** Adds a panel with `add`; a new column (`width`, when its spot asks for one) takes its room from
 * the centre, not from the columns that are there. */
export function addBeside(
  api: DockviewApi,
  add: () => IDockviewPanel,
  spot: Pick<Spot, "floating" | "width" | "height">,
  dir: TextDirection,
): IDockviewPanel {
  const centre = api.panels.some(
    (p) => p.group.api.location.type === "grid" && zoneOf(p) === "main",
  );
  const groups = new Map(columnsOf(api).map((panel) => [panel.group, panel]));
  const columns = [...groups.values()].map((panel) => ({ panel, width: panel.group.api.width }));
  const panel = add();
  sizeTo(panel, spot);
  const alone = panel.group.api.location.type === "grid" && panel.group.panels.length === 1;
  if (centre && alone && columnsOf(api).includes(panel))
    sizeColumns([...columns, { panel, width: panel.group.api.width }], dir);
  return panel;
}

/** Moves an open panel to `spot`. It is never removed, so its view doesn't close. */
export function moveTo(api: DockviewApi, panel: IDockviewPanel, spot: Spot, dir: TextDirection) {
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
  // after the move, which `followMoves` reads as a drag
  panel.api.updateParameters({ zone: spot.zone });
  sizeTo(panel, spot);
  panel.api.setActive();
}

/** Keeps what a docked panel is to the others (`zoneOf`) in step with the tabs a person drags: in
 * another view's group, what that view is; split off on its own, no zone's (`beside`), but a main
 * view stays one, where the next editors may open. */
export function followMoves(api: DockviewApi) {
  return api.onDidMovePanel(({ panel }) => {
    if (panel.group.api.location.type !== "grid") return;
    const mate = panel.group.panels.find((p) => p.id !== panel.id);
    const was = zoneOf(panel);
    const zone = mate ? zoneOf(mate) : was === "main" ? was : "beside";
    if (zone !== was) panel.api.updateParameters({ zone });
  });
}

/** Whether the home view is docked in its own zone, whose column takes its width. */
export const homeInPlace = (home: IDockviewPanel | undefined): boolean =>
  home?.group.api.location.type === "grid" && zoneOf(home) === pageSurfaces.zone(home.id);

/** What a person's choice for a view is remembered under: its view type. An editor has none:
 * moving one file is no wish for every other. */
const choiceKey = (client: Pick<ClientStub, "model">, id: string) =>
  isEditor(id) ? undefined : (pageSurfaces.type(client.model(id)) ?? id);

/** The zone the person last chose for the views of `id`'s type, in this browser. */
export function chosenFor(
  client: Pick<ClientStub, "model">,
  runtime: string,
  mode: DeviceMode,
  id: string,
): ChosenZone | undefined {
  const key = choiceKey(client, id);
  return key ? choices.load(runtime, mode)[key] : undefined;
}

/** Remembers the zone chosen for `id`'s type, or forgets it (undefined). */
export function rememberChoice(
  client: Pick<ClientStub, "model">,
  runtime: string,
  mode: DeviceMode,
  id: string,
  zone: ChosenZone | undefined,
): void {
  const key = choiceKey(client, id);
  if (key) choices.save(runtime, mode, key, zone);
}

/** The entries of a tab's menu: a text's key and English, and the zone it moves the view to (none:
 * where it would open by itself). They name the side the view goes to, whichever the zone's is. */
export function moveEntries(
  floats: boolean,
  dir: TextDirection,
): { text: [key: string, english: string]; zone: ChosenZone | undefined }[] {
  const left: [string, string] = ["tab.left", "Move to the left"];
  const right: [string, string] = ["tab.right", "Move to the right"];
  const [start, end] = dir === "rtl" ? [right, left] : [left, right];
  return [
    { text: start, zone: "side" },
    { text: ["tab.centre", "Move to the centre"], zone: "main" },
    { text: end, zone: "aside" },
    { text: ["tab.below", "Move below"], zone: "below" },
    ...(floats
      ? []
      : [{ text: ["tab.float", "Float"] as [string, string], zone: "floating" as const }]),
    { text: ["tab.reset", "Reset location"], zone: undefined },
  ];
}

/** Where a view of the centre opens in the assistant's page: a chat (one `listed` by another view) in
 * the middle, over the chat that is there; everything else beside it, over what is there. Undefined
 * where nothing of the centre is open yet. `recent`: the panels, the last in front first. */
export function assistantSpot(
  api: DockviewApi,
  surfaceId: string,
  recent: readonly string[],
  dir: TextDirection,
): NonNullable<Spot["position"]> | undefined {
  const isListed = (id: string) => !!pageSurfaces.info(id)?.listed;
  const listed = isListed(surfaceId);
  const at = (id: string) => (recent.includes(id) ? recent.indexOf(id) : recent.length);
  const centre = api.panels
    .filter((p) => p.id !== CENTRE && zoneOf(p) === "main" && p.group.api.location.type === "grid")
    .sort((a, b) => at(a.id) - at(b.id));
  const alike = centre.find((p) => isListed(viewIn(p)) === listed);
  if (alike) return { referencePanel: alike.id, direction: "within" };
  const [other] = centre;
  if (!other) return undefined;
  // the chat first, as one reads
  return { referencePanel: other.id, direction: listed === (dir === "ltr") ? "left" : "right" };
}
