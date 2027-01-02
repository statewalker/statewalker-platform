// The layers' runtime half: their commands, and the adapter that maps draw them with (src/layers.ts).

import { adapter, command, defineFragment, via } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import {
  ChangeShapes,
  DescribeLayer,
  FindShapes,
  GeoLayers,
  ID,
  RedoShapes,
  UndoShapes,
} from "./api.js";
import { Files, files, followMoves, isUnsaved, layers } from "./layers.js";

export default defineFragment({
  id: ID,
  title: "Map Layers",
  requires: [L10n],
  // a large file is written again a while after it was changed
  start: ({ workspace }, f) =>
    f.on((event) => {
      if (isUnsaved(event))
        workspace
          .requireFor(Files, undefined)
          .save(event.unsaved)
          .catch((e) => console.error(`${ID}: a file was not written:`, e));
    }),
  contributes: [
    adapter(GeoLayers, layers),
    adapter(Files, files),
    followMoves,
    command(DescribeLayer, via(GeoLayers, "describe"), {
      args: ({ file, property }) => [file, property],
    }),
    command(FindShapes, via(GeoLayers, "find"), { args: ({ file, ...query }) => [file, query] }),
    command(ChangeShapes, via(GeoLayers, "change"), {
      args: ({ file, ...changes }) => [file, changes],
    }),
    command(UndoShapes, via(GeoLayers, "undo"), { args: ({ file }) => [file] }),
    command(RedoShapes, via(GeoLayers, "redo"), { args: ({ file }) => [file] }),
  ],
});
