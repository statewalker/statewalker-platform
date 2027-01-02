// What the help says of the base maps. English here; the other languages are the sidecar's.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { BaseMapsView } from "./api.js";

export const help: HelpContribution = {
  topics: [
    {
      id: "base-maps",
      group: "files",
      title: "Base maps",
      text: "View › Base Maps shows the regions of the map of the world that are kept on this server. Maps are drawn from them alone, and ask no other server. Find a country, a region or a town, or draw an area: its size is shown before you download it. All users of the server share a region, and only a keeper deletes it. Under “What” choose the heights of the ground instead of the streets: maps then show shaded hills, or the ground in 3D.",
      keywords: ["map", "streets", "OpenStreetMap", "offline", "region", "download"],
      views: [BaseMapsView.type],
      order: 80,
    },
  ],
};
