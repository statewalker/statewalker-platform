// The notes fragment in the declaration API (ADR fragment-declaration-api,
// statewalker/statewalker-root#961): quick notes kept in its server part, reached only through its
// `Notes` adapter; one declaration per command, with its menu items and key; the notes view
// (views.ts); two settings. Its client half only defines NoteEditor (client/client.tsx).

import { setting, settingsGroup, Views } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ACTIVITYBAR, STATUSBAR, Workbench } from "@statewalker/system.workbench/api";
import { adapter, command, defineFragment, fail } from "../../../shim/index.ts";
import {
  AddNote,
  CopyNote,
  ID,
  ListNotes,
  NewNote,
  NOTES_TYPE,
  NOTES_VIEW,
  Notes,
  type NotesApi,
  RemoveNote,
  ShowNotes,
} from "./api.ts";
import { server } from "./server.ts";
import { type Settings, views } from "./views.ts";

const own = setting<Settings>;

export default defineFragment<typeof server, Settings>({
  id: ID,
  version: "1.0.0",
  title: "Notes",
  settings: { sort: "added", "copy-buttons": true },
  requires: [L10n, Views, Workbench],
  server,
  // its client half: NoteEditor (client/client.tsx); the view's tab is the view type's
  client: { source: "../client/client.tsx", components: ["NoteEditor"] },
  contributes: (f) => [
    adapter<NotesApi, typeof server>(Notes, ({ server }) => ({
      list: () => server.list(),
      add: (text) => server.add(text.trim()),
      remove: (id) => server.remove(id),
    })),

    command(ListNotes, async (ctx) => ({ notes: await ctx.get(Notes).list() }), {
      title: "List Notes",
    }),
    command(AddNote, async (ctx, { text }) => ctx.get(Notes).add(text), { title: "Add Note" }),
    command(
      NewNote,
      async (ctx, { text }) => {
        const workbench = ctx.get(Workbench);
        let value = text;
        if (value === undefined) {
          const answer = await workbench.ask({
            title: await ctx.t("newNote.title", "New Note"),
            inputs: [{ name: "text", label: await ctx.t("newNote.text", "Text"), value: "" }],
            choices: [
              { id: "ok", label: await ctx.t("newNote.add", "Add"), variant: "primary" },
              { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
            ],
          });
          if (answer.choice !== "ok") return { cancelled: true as const };
          value = String(answer.values.text ?? "");
        }
        if (!value.trim()) fail(NewNote, "empty", {});
        const note = await ctx.get(Notes).add(value);
        // Undo removes the note it added (apps/notes' Undo)
        workbench.notify("info", await ctx.t("newNote.added", "Note added: {text}", note), {
          actions: [
            {
              label: await ctx.t("newNote.undo", "Undo"),
              command: RemoveNote.id,
              args: { id: note.id },
            },
          ],
        });
        return note;
      },
      {
        title: "New Note…",
        menu: [
          { menu: "file", group: "1", key: "Ctrl+Alt+N", icon: "file-plus" },
          { menu: STATUSBAR, title: "New Note", icon: "file-plus" },
        ],
      },
    ),
    command(
      RemoveNote,
      async (ctx, { id }) => {
        if (!(await ctx.get(Notes).remove(id))) fail(RemoveNote, "not-found", { id });
        return { id };
      },
      { title: "Remove Note" },
    ),
    command(
      CopyNote,
      async (ctx, { id }) => {
        const note = (await ctx.get(Notes).list()).find((n) => n.id === id);
        if (!note) return fail(CopyNote, "not-found", { id });
        ctx.get(Workbench).notify("info", await ctx.t("copied", "Copied: {text}", note));
        return { text: note.text };
      },
      { title: "Copy Note" },
    ),
    command(
      ShowNotes,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: NOTES_VIEW, type: NOTES_TYPE }),
      }),
      {
        title: "Notes",
        menu: [
          { menu: "view", group: "5", icon: "notebook-pen" },
          // says which view is in front, as apps/notes' status item did
          { menu: STATUSBAR, title: "Notes view", align: "end", when: [NOTES_VIEW] },
          { menu: ACTIVITYBAR, icon: "notebook-pen" },
        ],
      },
    ),

    views(f),

    settingsGroup({ id: "notes", title: "Notes", order: 20 }),
    own({
      key: "sort",
      group: "notes",
      title: "Sort",
      description: "The order of the notes",
      type: "choice",
      choices: [
        { value: "added", label: "As added" },
        { value: "alphabetical", label: "Alphabetical" },
      ],
    }),
    own({
      key: "copy-buttons",
      was: ["copyButtons"],
      group: "notes",
      title: "Copy buttons",
      description: "A Copy button on each note",
      type: "boolean",
    }),
  ],
});
