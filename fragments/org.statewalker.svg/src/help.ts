// What the help says of drawings; the sidecar translates it.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { EDITOR } from "./views.js";

export const drawingHelp: HelpContribution = {
  topics: [
    {
      id: "drawing",
      group: "start",
      order: 5,
      title: "Draw a picture",
      text: `A file whose name ends in **.svg** opens as a drawing. To start one, make a new file with such a name.

- The strip at the edge holds what the pointer does: **Select** (\`V\`), **Rectangle** (\`R\`), **Ellipse** (\`E\`), **Line** (\`L\`) and **Text** (\`T\`). Drag to draw; hold \`Shift\` for a square, a circle or a straight line.
- Click a shape to select it, and drag it to move it. Its handles change its size. Double-click goes into a group, or changes the words of a text. The arrow keys move the shape a little, with \`Shift\` further.
- Its tools stand beside it: colors, **Duplicate**, **Bring Forward**, **Send Backward**, **Delete Shape**. **Properties**, in the View menu, has the exact values.
- **Layers**, in the View menu (**Outline**), lists the shapes, those on top first. There you hide, lock or reorder them.
- \`Ctrl\` and the wheel, or the **Zoom** tool, bring the drawing closer.

What the editor doesn't know of a file from another program stays in it as it was. Where there are shared drawings (**.drawing**), a file that their editor can show whole opens in it, and one with gradients, filters or pictures opens here. To see its text, choose **Open With…** in the explorer.`,
      keywords: ["svg", "vector", "image", "draw", "shape", "layers", "picture", "diagram"],
      views: [EDITOR],
    },
  ],
};
