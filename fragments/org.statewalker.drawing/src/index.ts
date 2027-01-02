// The drawings' runtime half: their commands, and the adapter that the fragment's views and other
// fragments work with (src/drawings.ts).

import {
  adapter,
  command,
  defineFragment,
  fail,
  isFailed,
  provide,
  via,
} from "@statewalker/core.sdk";
import { FileContent, NewFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import {
  Drawings,
  EditDrawing,
  EXTENSION,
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
import { fileActions } from "./file-actions.js";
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
    fileActions(),
    command(
      NewDrawing,
      async (ctx, { file, folder, name, steps = [] }) => {
        if (file !== undefined) {
          const made = await ctx.get(Drawings).create(file, steps);
          if (!isFailed(made)) return made;
          const { code, data } = made["~failed"];
          return fail(NewDrawing, code as "exists", data as { file: string });
        }
        const own = name?.trim() || (await ctx.t("new.name", "Drawing"));
        for (let i = 1; ; i++) {
          const made = await ctx.command(NewFile).settle({
            ...(folder !== undefined && { uri: folder }),
            name: `${own}${i > 1 ? ` ${i}` : ""}${EXTENSION}`,
          });
          if ("error" in made) {
            if (made.error.code === "exists") continue;
            return fail(NewDrawing, "no-place", { reason: made.error.message });
          }
          const { uri } = made.value as { uri: string };
          if (!steps.length) return { file: uri, changed: 0, ids: [] };
          const drawn = await ctx.command(EditDrawing).settle({ file: uri, steps });
          if ("value" in drawn) return drawn.value;
          // nothing was asked for that could be drawn: no empty file stays
          await ctx.workspace.resource(uri).require(FileContent).remove();
          const { code, data } = drawn.error as { code: string; data?: unknown };
          return fail(NewDrawing, code as "exists", data as { file: string });
        }
      },
      { menu: { menu: "file", group: "new", order: 5, icon: "shapes" } },
    ),
    command(ReadDrawing, via(Drawings, "read"), { args: ({ file, ...query }) => [file, query] }),
    command(EditDrawing, via(Drawings, "edit"), { args: ({ file, steps }) => [file, steps] }),
    command(UndoDrawing, via(Drawings, "undo"), { args: ({ file }) => [file] }),
    command(SaveSvg, via(Drawings, "saveSvg"), { args: ({ file, to }) => [file, to] }),
    command(RedoDrawing, via(Drawings, "redo"), { args: ({ file }) => [file] }),
  ],
});
