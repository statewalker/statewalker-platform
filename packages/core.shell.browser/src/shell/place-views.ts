// The views of the place in front (app-places.ts) among the page's panels: which are shown, how the
// dock is left when another place comes, and how it comes back.

import { placeCommands } from "@statewalker/core.sdk";
import { isEditor } from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import type { DockviewApi } from "dockview-react";
import { appPlaces, inLocale, type LeftPlace } from "./app-places.js";
import type { TextDirection } from "./direction.js";
import { workedIn } from "./dock.js";
import { newViews } from "./new-views.js";
import { pageTabs } from "./page-tabs.js";
import { type PhoneView, phonePlace } from "./phone.js";
import { placeOfGroup, type RailButton } from "./rail.js";
import { pageSides, SIDES, type Side } from "./sides.js";
import { pageSurfaces } from "./surfaces.js";
import type { ChosenZone } from "./view-place.js";

type Models = Pick<ClientStub, "model">;

/** The panels `ids` as a page knows them before they are placed: their types and wishes. */
export const asViews = (ids: readonly string[], client: Models): PhoneView[] =>
  ids.map((id) => {
    const shows = pageTabs.surfaceOf(id);
    const model = client.model(shows);
    return {
      id,
      type: pageSurfaces.type(model),
      zone: pageSurfaces.zone(shows),
      places: pageSurfaces.wishes(shows, model),
    };
  });

/** The command of a panel's view that a place names. */
export const openedBy = (client: Models, id: string): string | undefined =>
  pageSurfaces.by(client.model(pageTabs.surfaceOf(id)));

/** Whether a panel's view is in the place in front. */
export const isHere = (client: Models, id: string): boolean =>
  isEditor(pageTabs.surfaceOf(id)) || appPlaces.has(id, openedBy(client, id));

/** Those of `ids` to show: the views of the place in front, and what stands in the centre and no
 * place names (a chat, a notebook), which is there in every place as a file is. `centred`: whether
 * an open panel stands there, when it is known. */
export function shownHere(
  ids: readonly string[],
  client: Models,
  centred: (id: string) => boolean | undefined = () => undefined,
): string[] {
  if (!appPlaces.on) return [...ids];
  const views = asViews(ids, client);
  return views
    .filter(
      (view) =>
        isHere(client, view.id) ||
        (!openedBy(client, view.id) && (centred(view.id) ?? phonePlace(view, views) === "front")),
    )
    .map(({ id }) => id);
}

/** Whether views stand in the centre of a dock. One the dock closed, as it stood at a side and is of
 * another place, stays known for that: asked where it would open instead, it might come back to the
 * centre's views, be drawn at its side and be closed again, without end. */
export class Centred {
  readonly #stood = new Map<string, boolean>();
  readonly #kept: (id: string) => boolean | undefined;

  /** `kept`: whether a view stood there in the arrangement the dock comes back with. */
  constructor(kept: (id: string) => boolean | undefined = () => undefined) {
    this.#kept = kept;
  }

  /** `stands`: whether its panel is there, undefined without one; `chosen`: the zone the person wants
   * the views of its type in. Undefined when nothing tells. */
  of(
    id: string,
    stands: boolean | undefined,
    chosen: () => ChosenZone | undefined,
  ): boolean | undefined {
    if (stands !== undefined) this.#stood.set(id, stands);
    const known = this.#stood.get(id) ?? this.#kept(id);
    if (known !== undefined) return known;
    const zone = chosen();
    return zone && (zone === "main" || zone === "floating");
  }

  /** The views open still: what the others were is forgotten. */
  keep(ids: readonly string[]): void {
    for (const id of this.#stood.keys()) if (!ids.includes(id)) this.#stood.delete(id);
  }
}

/** The views of the place in the centre, among the documents; `shown`: in front there. */
export const centreViews = (
  api: Pick<DockviewApi, "groups">,
  client: Models,
): { id: string; shown: boolean }[] =>
  api.groups
    .filter((g) => g.api.location.type === "grid" && placeOfGroup(g, pageSides) === "main")
    .flatMap((group) =>
      group.panels
        .filter(({ id }) => openedBy(client, id))
        .map(({ id }) => ({ id, shown: group.activePanel?.id === id })),
    );

const ZONE: Record<Side, ChosenZone> = { start: "side", end: "aside", below: "below" };

/** How the dock stands: the views around its centre and those of the place in it, and the document in
 * front. `recent`: the panels, the last in front first. */
export function arrangementOf(
  api: DockviewApi,
  client: Models,
  recent: readonly string[],
): LeftPlace {
  const groups = api.groups.flatMap((group) => {
    if (group.api.location.type !== "grid") return [];
    const side = placeOfGroup(group, pageSides);
    return side === "main" ? [] : [{ group, side }];
  });
  const folded = pageSides.folded();
  const sizes: LeftPlace["sizes"] = {};
  for (const { group, side } of groups)
    sizes[side] ??=
      folded[side]?.[group.id] ?? (side === "below" ? group.api.height : group.api.width);
  return {
    views: [
      ...SIDES.flatMap((side) =>
        groups
          .filter((g) => g.side === side)
          .flatMap(({ group }) => group.panels.map(({ id }) => ({ id, zone: ZONE[side] }))),
      ),
      ...centreViews(api, client).map(({ id }) => ({ id, zone: "main" as const })),
    ],
    front: groups.flatMap(({ group }) => (group.activePanel ? [group.activePanel.id] : [])),
    sizes,
    folded: SIDES.filter((side) => folded[side]),
    document: workedIn(api, recent),
  };
}

/** The size a view's side had as its place was left. */
export const sizeLeft = (
  left: LeftPlace | undefined,
  zone: ChosenZone | undefined,
): { width?: number; height?: number } => {
  const side = SIDES.find((s) => ZONE[s] === zone);
  const size = side && left?.sizes[side];
  return size ? (side === "below" ? { height: size } : { width: size }) : {};
};

/** Gives the sides the sizes they had as the place was left: a view that stayed from the place before
 * keeps its column as it was there. From the left to the right, so that the centre takes the rest. */
export function sizeSides(
  api: Pick<DockviewApi, "groups">,
  left: LeftPlace | undefined,
  dir: TextDirection,
): void {
  const sides: Side[] = dir === "ltr" ? ["start", "end", "below"] : ["end", "start", "below"];
  const folded = pageSides.folded();
  for (const side of sides) {
    const size = left?.sizes[side];
    const group = api.groups.find(
      (g) => g.api.location.type === "grid" && placeOfGroup(g, pageSides) === side,
    );
    if (!size || !group || folded[side]) continue;
    group.api.setSize(side === "below" ? { height: size } : { width: size });
  }
}

/** Brings back what was in front as the place was left, and folds what was folded; the document
 * last. Without `left`, the document stays in front. */
export function arrangeAs(
  api: DockviewApi,
  left: LeftPlace | undefined,
  recent: readonly string[],
): void {
  for (const id of left?.front ?? []) api.getPanel(id)?.api.setActive();
  for (const side of left?.folded ?? []) pageSides.fold(side);
  const document = left?.document && api.getPanel(left.document);
  const front = document || api.getPanel(workedIn(api, recent) ?? "");
  front?.api.setActive();
}

/** An open view of the place, as the bar has it. */
export interface OpenView {
  by: string | undefined;
  button: RailButton;
}

/** The buttons of the place in front, in its order: an open view's own; of one that is closed, its
 * menu entry's (`entryOf`); of those that open as tabs, one for all: it brings the last one shown to
 * the front, else opens each (`openAll`). Then the open views that no place of the perspective names. */
export function placeButtons(
  open: readonly OpenView[],
  entryOf: (command: string) => RailButton | undefined,
  openAll: (commands: readonly string[]) => void,
  locale: string,
  recent: readonly string[] = [],
): RailButton[] {
  const views = appPlaces.front()?.views ?? [];
  const of = (commands: readonly string[]) =>
    open.filter(({ by }) => by !== undefined && commands.includes(by)).map((o) => o.button);
  const rank = (b: RailButton) => recent.indexOf(b.id) >>> 0;
  return [
    ...views.flatMap((view): RailButton[] => {
      const commands = placeCommands(view);
      const buttons = of(commands);
      if (typeof view === "string" || !("tabs" in view)) {
        const entry = buttons.length ? undefined : entryOf(commands[0] ?? "");
        return entry ? [{ ...entry, fresh: commands.some(newViews.has) }] : buttons;
      }
      const last = [...buttons].sort((a, b) => rank(a) - rank(b))[0];
      const shown = buttons.find((b) => b.pressed);
      const one = shown ?? last;
      return [
        {
          id: commands[0] ?? "",
          title: inLocale(view.title, locale) ?? "",
          icon: view.icon,
          fresh: commands.some(newViews.has),
          pressed: !!shown,
          onClick: one ? one.onClick : () => openAll(commands),
        },
      ];
    }),
    ...open.filter(({ by }) => !by || !appPlaces.names(by)).map((o) => o.button),
  ];
}

/** Whether a place's first view comes to the front as somebody enters the place. `again`: it was in
 * front already, so its icon asks for what it stands for, whatever was opened over it. Else it is as
 * it was `left`, if it `has` a view open. */
export const bringsFirst = (place: { again: boolean; has: boolean; left: boolean }): boolean =>
  place.again || !place.has || !place.left;
