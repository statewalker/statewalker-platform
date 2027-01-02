// The layers' runtime half: their commands, and the adapter that maps draw them with (src/layers.ts).

import {
  Access,
  adapter,
  command,
  defineFragment,
  parentUri,
  provide,
  via,
} from "@statewalker/core.sdk";
import { FileActions } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  ChangeShapes,
  DescribeLayer,
  FindShapes,
  GeoLayers,
  ID,
  RedoShapes,
  TurnTiles,
  UndoShapes,
} from "./api.js";
import { answer, serve } from "./archives.js";
import { Files, files, followMoves, isUnsaved, layers } from "./layers.js";
import type { server } from "./server.js";
import { TileJobs, type Turns } from "./tokens.js";
import { steps, turn } from "./turn.js";

export default defineFragment({
  id: ID,
  title: "Map Layers",
  requires: [L10n],
  // its server part asks for tiles out of files
  answer,
  steps,
  start({ workspace }, f) {
    const unserve = serve(workspace);
    // a large file is written again a while after it was changed
    const off = f.on((event) => {
      if (isUnsaved(event))
        workspace
          .requireFor(Files, undefined)
          .save(event.unsaved)
          .catch((e) => console.error(`${ID}: a file was not written:`, e));
    });
    return () => {
      unserve();
      off();
    };
  },
  contributes: [
    adapter(GeoLayers, layers),
    adapter(Files, files),
    followMoves,
    command(DescribeLayer, via(GeoLayers, "describe"), {
      args: ({ file, property, params }) => [file, property, params],
    }),
    command(FindShapes, via(GeoLayers, "find"), {
      args: ({ file, params, ...query }) => [file, query, params],
    }),
    command(ChangeShapes, via(GeoLayers, "change"), {
      args: ({ file, ...changes }) => [file, changes],
    }),
    command(UndoShapes, via(GeoLayers, "undo"), { args: ({ file }) => [file] }),
    command(RedoShapes, via(GeoLayers, "redo"), { args: ({ file }) => [file] }),
    adapter<Turns, typeof server>(TileJobs, (f) => ({
      start: (title, params) => f.server.start(title, params),
    })),
    command(TurnTiles, (ctx, args) => turn(ctx, args, ctx.get(TileJobs))),
    provide(FileActions, {
      level: "workspace",
      create: (workspace) => ({
        async offer(uris, { caller }) {
          const [file] = uris;
          if (!file || uris.length > 1 || !/\.mbtiles$/i.test(file)) return [];
          const rights = workspace.require(Access).of(caller ? { caller } : {});
          if (!["write", "admin"].includes(rights(`${parentUri(file)}/a.pmtiles`))) return [];
          const t = await workspace.require(L10n).translator(ID);
          return [
            {
              group: "new",
              title: t("action.turn", "Make a PMTiles File"),
              icon: "map",
              command: TurnTiles.id,
              args: { file },
            },
          ];
        },
      }),
    }),
  ],
});
