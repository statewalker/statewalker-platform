// What the help says of drawings; the sidecar translates it.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EDITOR } from "./views.js";

export const drawingHelp: HelpContribution = {
  topics: [
    {
      id: "drawing",
      group: "start",
      order: 6,
      title: "Draw and plan together",
      text: `A file whose name ends in **.drawing** opens as a drawing that several people and assistants change at the same time. Every change is saved at once. To start one, make a new file with such a name.

- The strip at the edge has what the pointer makes: **Rectangle** (\`R\`), **Ellipse** (\`E\`), **Arrow** (\`A\`), **Path** (\`P\`) and **Text** (\`T\`). Drag to draw, or click. Without a pointer, the arrow keys move a cross and \`Enter\` sets its points.
- An arrow that starts or ends on a shape holds on to it and follows it. Pull its end away to let go, and its middle to bend it.
- A path gets a point with each click; pull to bend it there. Click the first point to close it, the last one to end it. \`Escape\` gives up.
- Double-click a text to change its words, and a path to change its points: pull them, double-click the line for one more, \`Delete\` takes one away.
- Click a shape to select it, and drag it to move it. It snaps to the edges and centers of its neighbors; hold \`Ctrl\` to place it freely, \`Shift\` to keep it on a straight line, \`Alt\` to move a copy.
- The handles change its size, the round one over it turns it. \`Shift\` at a corner keeps its proportions, \`Alt\` at a side slants it.
- Drag from an empty place to select several shapes, or click with \`Shift\`. \`Ctrl+G\` groups them, and a double-click goes into a group.
- \`Ctrl+Z\` takes back your own changes only. What others did stays.
- **Properties**, in the View menu, has the exact values. **Layers**, in the same menu (**Outline**), hides, locks and reorders shapes.
- The wheel moves the view, \`Ctrl\` and the wheel bring it closer. Hold the space bar to move the view by hand. On a touch screen use two fingers.
- **Save as SVG**, in the File menu, writes a picture beside the drawing.`,
      keywords: ["drawing", "vector", "draw", "shape", "layers", "picture", "diagram", "board"],
      views: [EDITOR],
    },
  ],
};
