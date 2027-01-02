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
      text: `A file whose name ends in **.drawing** opens as a drawing that several people and assistants change at the same time. Every change is saved at once. To start one, choose **New Drawing** in the File menu or in the menu of a folder.

- The strip at the edge has what the pointer makes: **Rectangle** (\`R\`), **Ellipse** (\`E\`), **Arrow** (\`A\`), **Path** (\`P\`) and **Text** (\`T\`). Drag to draw, or click. Without a pointer, the arrow keys move a cross and \`Enter\` sets its points.
- An arrow that starts or ends on a shape holds on to it and follows it. Pull its end away to let go, and its middle to bend it.
- A path gets a point with each click; pull to bend it there. Click the first point to close it, the last one to end it. \`Escape\` gives up.
- Double-click a text to change its words, and a path to change its points: pull them, double-click the line for one more, \`Delete\` takes one away.
- **Pen** (\`N\`) and **Highlighter** (\`M\`) write by hand, with the pressure of a stylus where the device knows it. The **Eraser** (\`X\`), or the other end of the stylus, takes whole strokes away. Whoever writes with a stylus moves the view with a finger.
- Click a shape to select it, and drag it to move it. It snaps to the edges and centers of its neighbors; hold \`Ctrl\` to place it freely, \`Shift\` to keep it on a straight line, \`Alt\` to move a copy.
- The handles change its size, the round one over it turns it. \`Shift\` at a corner keeps its proportions, \`Alt\` at a side slants it.
- Drag from an empty place to select several shapes, or click with \`Shift\`. \`Ctrl+G\` groups them, and a double-click goes into a group.
- \`Ctrl+Z\` takes back your own changes only. What others did stays.
- **Properties** has the exact values. Places are measured from the dotted zero lines, which are there while something is selected. **Outline** lists the shapes as layers: it hides, locks and reorders them. **Find a Command** opens either by its name.
- The wheel moves the view, \`Ctrl\` and the wheel bring it closer. Hold the space bar to move the view by hand. On a touch screen use two fingers.
- **Cut Out of the Others** takes the area of the selected shape away from all that it touches.
- **Save as SVG**, in the File menu, writes a picture beside the drawing.
- A note shows a drawing as it shows a picture: \`![Plan](plan.drawing)\` in Markdown. Click it to draw in the note; **Done** or \`Escape\` goes back to the text. Pages built of the notes, and their prints, have it as a picture.
- A **GeoJSON** file (\`.geojson\`) opens in the same way, with a million shapes too. It holds areas, lines and points, without groups and texts. A large file is read for a while the first time, and what you change is written into it some seconds later.
- An **SVG** picture (\`.svg\`) opens in the same way when this editor can show all of it. A change goes into its own place in the file, and everything else there stays as it was. The dashed line is the edge of the picture.`,
      keywords: [
        "drawing",
        "vector",
        "draw",
        "shape",
        "layers",
        "picture",
        "diagram",
        "board",
        "note",
      ],
      views: [EDITOR],
    },
  ],
};
