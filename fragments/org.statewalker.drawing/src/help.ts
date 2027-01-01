// What the help says of drawings; the sidecar translates it.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EDITOR } from "./views.js";

export const drawingHelp: HelpContribution = {
  topics: [
    {
      id: "drawing",
      group: "start",
      order: 6,
      title: "Work on a drawing together",
      text: `A file whose name ends in **.drawing** opens as a drawing that several people and assistants change at the same time. Every change is saved at once.

- Click a shape to select it, and drag it to move it. It snaps to the edges and centers of its neighbors; hold \`Ctrl\` to place it freely, \`Shift\` to keep it on a straight line, \`Alt\` to move a copy.
- The handles change its size, the round one over it turns it. \`Shift\` at a corner keeps its proportions, \`Alt\` at a side slants it.
- Drag from an empty place to select several shapes, or click with \`Shift\`. \`Ctrl+G\` groups them, and a double-click goes into a group.
- \`Ctrl+Z\` takes back your own changes only. What others did stays.
- **Properties**, in the View menu, has the exact values. **Layers**, in the same menu (**Outline**), hides, locks and reorders shapes.
- The wheel moves the view, \`Ctrl\` and the wheel bring it closer. Hold the space bar to move the view by hand. On a touch screen use two fingers.`,
      keywords: ["drawing", "vector", "draw", "shape", "layers", "picture", "diagram", "board"],
      views: [EDITOR],
    },
  ],
};
