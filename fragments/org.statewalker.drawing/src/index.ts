// The drawings' runtime half: their commands, and the adapter that the fragment's views and other
// fragments work with (src/drawings.ts).

import { adapter, command, defineFragment, via } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import {
  Drawings,
  EditDrawing,
  ID,
  NewDrawing,
  ReadDrawing,
  RedoDrawing,
  UndoDrawing,
  VECTOR_MAP,
} from "./api.js";
import { drawings, followMoves, Hands, hands } from "./drawings.js";
import { views } from "./views.js";

export default defineFragment({
  id: ID,
  title: "Drawings",
  requires: [L10n],
  client: { source: "../client/client.tsx", components: [VECTOR_MAP] },
  contributes: [
    adapter(Drawings, drawings),
    adapter(Hands, hands),
    ...views(),
    followMoves,
    command(NewDrawing, via(Drawings, "create"), {
      args: ({ file, steps = [] }) => [file, steps],
    }),
    command(ReadDrawing, via(Drawings, "read"), { args: ({ file, ...query }) => [file, query] }),
    command(EditDrawing, via(Drawings, "edit"), { args: ({ file, steps }) => [file, steps] }),
    command(UndoDrawing, via(Drawings, "undo"), { args: ({ file }) => [file] }),
    command(RedoDrawing, via(Drawings, "redo"), { args: ({ file }) => [file] }),
  ],
});
