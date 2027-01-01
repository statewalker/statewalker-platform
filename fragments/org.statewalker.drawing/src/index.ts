// The drawings' runtime half: their commands, and the adapter that the fragment's views and other
// fragments work with (src/drawings.ts).

import { adapter, command, defineFragment, provide, via } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import {
  Drawings,
  EditDrawing,
  ID,
  NewDrawing,
  ReadDrawing,
  RedoDrawing,
  SaveSvg,
  UndoDrawing,
  VECTOR_MAP,
  VECTOR_NOTE,
} from "./api.js";
import { drawings, followMoves, Hands, hands, isUnsaved } from "./drawings.js";
import { drawingHelp } from "./help.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Drawings",
  requires: [L10n],
  client: { source: "../client/client.tsx", components: [VECTOR_MAP, VECTOR_NOTE] },
  // a large file is written again a while after it was changed
  start: ({ workspace }, f) =>
    f.on((event) => {
      if (isUnsaved(event))
        workspace
          .requireFor(Hands, undefined)
          .save(event.unsaved)
          .catch((e) => console.error(`${ID}: a file was not written:`, e));
    }),
  contributes: [
    adapter(Drawings, drawings),
    adapter(Hands, hands),
    ...views(),
    followMoves,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => drawingHelp }) }),
    command(NewDrawing, via(Drawings, "create"), {
      args: ({ file, steps = [] }) => [file, steps],
    }),
    command(ReadDrawing, via(Drawings, "read"), { args: ({ file, ...query }) => [file, query] }),
    command(EditDrawing, via(Drawings, "edit"), { args: ({ file, steps }) => [file, steps] }),
    command(UndoDrawing, via(Drawings, "undo"), { args: ({ file }) => [file] }),
    command(SaveSvg, via(Drawings, "saveSvg"), { args: ({ file, to }) => [file, to] }),
    command(RedoDrawing, via(Drawings, "redo"), { args: ({ file }) => [file] }),
  ],
});
