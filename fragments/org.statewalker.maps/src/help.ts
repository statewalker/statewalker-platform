// What the help says of the maps. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EDITOR } from "./api.js";

export const help: HelpContribution = {
  topics: [
    {
      id: "maps",
      group: "files",
      title: "Maps",
      text: `File › New Map makes a map: a file that ends with \`.map.json\`. Drag it to look elsewhere, and turn the wheel to come closer. Take the pin and press on the map to put a place there; a click on a place shows its name and description, and a drag moves it. “Start Here” keeps what you see as what the map opens with.

A note shows a map in its text: \`![Our trip](trip.map.json)\`. A click works in it there.

Streets and names come from the base maps of the server, in View › Base Maps. Without one, only the outline of the land is seen.`,
      keywords: ["map", "place", "pin", "marker", "geography", "travel"],
      views: [EDITOR],
      order: 79,
    },
  ],
};
