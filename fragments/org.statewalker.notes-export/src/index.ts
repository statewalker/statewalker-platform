// The notes-export fragment (statewalker-root#831, N4): what the old apps/notes demo installed
// from its catalog while running. It adds an Export action to the notes view through notes'
// actions point, keeps each export (stamped with the version that made it) in its own instance,
// and shows them in an Exports view; agents export and list through its commands.

import { act, bind, column, list, row, text } from "@statewalker/core.a2ui";
import {
  command,
  defineFragment,
  menu,
  provide,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { type Note, NoteActions, Notes } from "@statewalker/fragment.notes/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  EXPORTS_TYPE,
  EXPORTS_VIEW,
  ExportNotes,
  ID,
  ListExports,
  ShowExports,
  VERSION,
} from "./api.js";
import { type Link, server } from "./server.js";

const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** Exports `notes`; the Exports view, if open, reads again. */
async function exportNotes(f: Link, workspace: Workspace, notes: Note[]) {
  const made = await f.server.add(notes, VERSION);
  const views = workspace.require(Views);
  if ((await views.list()).includes(EXPORTS_VIEW))
    views.reload(EXPORTS_VIEW).catch(() => {
      // closed meanwhile
    });
  return made;
}

export default defineFragment({
  id: ID,
  version: VERSION,
  title: "Notes Export",
  requires: [Notes, L10n, Views],
  server,
  // where the page shows its view, and its tab (client/client.ts)
  client: { source: "../client/client.ts", components: [] },
  contributes: (f) => [
    provide(NoteActions, {
      level: "workspace",
      title: "Export",
      create: (workspace) => ({
        run: async (notes) => {
          await exportNotes(f, workspace, notes);
          const t = await textsOf(workspace);
          return { message: t("exported", "Exported {count} notes", { count: notes.length }) };
        },
      }),
    }),
    command(
      ExportNotes,
      async ({ workspace }) => {
        const notes = await workspace.require(Notes).list();
        const made = await exportNotes(f, workspace, notes);
        return { id: made.id, count: notes.length, version: made.version };
      },
      "Export Notes",
    ),
    command(ListExports, async () => ({ exports: await f.server.list() }), "List Exports"),
    command(
      ShowExports,
      async ({ workspace }) => ({
        surfaceId: await workspace.require(Views).open({ id: EXPORTS_VIEW, type: EXPORTS_TYPE }),
      }),
      "Exports",
    ),
    menu(ShowExports, { menu: "view", title: "Exports", group: "5", icon: "download" }),
    viewType({
      type: EXPORTS_TYPE,
      data: ["title", "exports", "empty", "exportNow"],
      async load(object, { workspace }) {
        const t = await textsOf(workspace);
        const exports = await f.server.list();
        object.data.title = t("view.title", "Exports");
        object.data.exportNow = t("view.exportNow", "Export Now");
        object.data.empty = exports.length ? "" : t("view.empty", "No exports yet");
        object.data.exports = exports.map((e) => ({
          id: e.id,
          summary: t("view.summary", "{count} notes, version {version}, {at}", {
            count: e.notes.length,
            version: e.version,
            at: new Date(e.at).toISOString(),
          }),
        }));
      },
      components: () => [
        column("root", ["title", "empty", "exports", "export"]),
        text("title", bind("/title"), "h4"),
        text("empty", bind("/empty"), "caption"),
        list("exports", "item", "/exports"),
        row("item", ["item.summary"]),
        text("item.summary", bind("summary")),
        ...act("export", bind("/exportNow"), "export"),
      ],
      actions: {
        async export({ scope }) {
          await scope.runtime.run(ExportNotes, {});
        },
      },
    }),
  ],
});
