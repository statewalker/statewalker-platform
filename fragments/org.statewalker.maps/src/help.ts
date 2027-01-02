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

A layer draws the shapes of a GeoJSON file (\`.geojson\`) of your projects on the map, even a hundred thousand of them. Open “Layers” (\`L\`), add the file, and choose the property that gives the colors. A click on a shape shows what the file says of it. Files of map tiles that were made elsewhere (\`.pmtiles\`, \`.mbtiles\`) are layers too.

A note shows a map in its text: \`![Our trip](trip.map.json)\`. A click works in it there.

Streets and names come from the base maps of the server, in View › Base Maps. Without one, only the outline of the land is seen. Should the map stay empty or move slowly, choose “Draw Without WebGL” in the View menu.

“Shaded Hills” and “3D”, in the map's tools, show the heights of the ground, where the base maps have heights. Turn and tilt a map in 3D with the right mouse button, with two fingers, or with \`Shift\` and the arrow keys.`,
      keywords: ["map", "place", "pin", "marker", "geography", "travel", "layer", "geojson"],
      views: [EDITOR],
      order: 79,
    },
  ],
};
