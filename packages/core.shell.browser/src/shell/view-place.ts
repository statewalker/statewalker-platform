// Where a view would like to open (`ViewType.place`, sent with its surface at `/surface`;
// statewalker/statewalker-root#1059), read against the dock: the first wish that can be met.

import type { ViewPlace } from "@statewalker/core.sdk/views";
import type { TextDirection } from "./direction.js";

/** An open panel, as a wish reads it. */
export interface OpenView {
  id: string;
  /** Its view type (`/surface`), once known. */
  type: string | undefined;
  floating: boolean;
}

interface Size {
  width?: number | undefined;
  height?: number | undefined;
}

/** A corner of the dock, as DockView anchors a floating window. */
type Corner = ({ top: number } | { bottom: number }) & ({ left: number } | { right: number });

/** A wish that can be met: a zone (placed as every view of the zone is), a floating window, or a
 * position next to another panel. */
export type MetPlace =
  | ({ kind: "zone"; zone: "main" | "side" | "aside" | "below" } & Size)
  | { kind: "floating"; width: number; height: number; position: Corner }
  | ({
      kind: "beside";
      referencePanel: string;
      direction: "left" | "right" | "above" | "below" | "within";
    } & Size);

/** The zones a person can move a view to (its tab's menu). */
export const CHOSEN_ZONES = ["side", "main", "aside", "below", "floating"] as const;
export type ChosenZone = (typeof CHOSEN_ZONES)[number];

/** The place a person's choice asks for: the view type's own wish of that zone, if it has one (its
 * size, its corner), else the zone. */
export const chosenPlace = (zone: ChosenZone, places: readonly ViewPlace[]): ViewPlace =>
  places.find((p) => "zone" in p && p.zone === zone) ?? { zone };

const FLOATING = { width: 360, height: 320, margin: 24 };

/** The first of `places` that can be met with the panels `open`, the last in front first;
 * undefined when none can. */
export function meetPlace(
  places: readonly ViewPlace[],
  open: readonly OpenView[],
  dir: TextDirection = "ltr",
): MetPlace | undefined {
  const sideOf = (side: "start" | "end") =>
    (side === "start") === (dir === "ltr") ? "left" : "right";
  for (const place of places) {
    const { width, height } = place;
    if ("beside" in place) {
      const { beside, side } = place;
      // a floating window takes tabs, but is not split
      const mate = open.find((p) => p.type === beside && (side === "tab" || !p.floating));
      if (!mate) continue;
      const direction =
        side === "tab" ? "within" : side === "start" || side === "end" ? sideOf(side) : side;
      return { kind: "beside", referencePanel: mate.id, direction, width, height };
    }
    if (place.zone !== "floating") return { kind: "zone", zone: place.zone, width, height };
    const [edge, side] = (place.corner ?? "top-end").split("-") as [
      "top" | "bottom",
      "start" | "end",
    ];
    const position = { [edge]: FLOATING.margin, [sideOf(side)]: FLOATING.margin } as Corner;
    return {
      kind: "floating",
      width: width ?? FLOATING.width,
      height: height ?? FLOATING.height,
      position,
    };
  }
  return undefined;
}
