// What the help says of floor plans; the sidecar translates it.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { MODEL } from "./views.js";

export const planHelp: HelpContribution = {
  topics: [
    {
      id: "plan",
      group: "start",
      order: 7,
      title: "Plan a house",
      text: `A drawing (a file whose name ends in **.drawing**) can hold walls and doors. A unit of it is a centimeter. **New Floor Plan**, in the File menu or in the menu of a folder, begins one with a room.

- Take **Wall** in the strip at the edge, and drag from one end to the other; \`Shift\` keeps it straight. An end near another wall joins it. \`Escape\` puts the tool away.
- Take **Door** and click a wall: the door stands in it. Pull the door along its wall, or to another one. It goes with its wall.
- **Show in 3D**, in the menu of the file in the explorer, shows the plan as a model, which follows each change. Drag to turn it, drag with the right button to move it, and use the wheel to come closer. The buttons over it, or the arrow keys, \`+\`, \`-\` and \`Home\`, do the same. It has walls, the doors in them, and filled rectangles as floors, and says how many other shapes it leaves out.

An assistant makes the same objects: a \`wall\` with \`{from: {x, y}, to: {x, y}, thick?, high?}\`, and a \`door\` with \`{w?, high?}\`, whose \`x\` and \`y\` are its middle, near a wall.`,
      keywords: ["floor plan", "house", "wall", "door", "room", "3d", "architecture"],
      views: [MODEL],
    },
  ],
};
