// The notes fragment (statewalker-root#831, N1), in the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1012): quick notes kept in its server
// part, reached only through its `Notes` adapter, which acts as each call's caller; one
// declaration per command, with its menu items and key; the notes view (views.ts), reloaded by
// the typed change the server part announces; two settings; its texts (English here, other
// languages in sidecars). Its client half only defines NoteEditor (client/client.tsx): the view's
// tab is the view type's.

import {
  adapter,
  command,
  defineFragment,
  fail,
  setting,
  settingsGroup,
  Views,
} from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import { ACTIVITYBAR, STATUSBAR, Workbench } from "@statewalker/system.workbench/api";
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
} from "./api.js";
import { type Settings, server } from "./server.js";
import { views } from "./views.js";

const own = setting<Settings>;

export default defineFragment<typeof server, Settings>({
  id: ID,
  version: "1.0.0",
  title: "Notes",
  settings: { sort: "added", "copy-buttons": true },
  requires: [L10n, Views, Workbench],
  server,
  // its client half: NoteEditor (client/client.tsx)
  client: { source: "../client/client.tsx", components: ["NoteEditor"] },
  contributes: (f) => [
    // the notes, as the caller
    adapter<NotesApi, typeof server>(Notes, ({ server }) => ({
      list: () => server.list(),
      add: (text) => server.add(text.trim()),
      remove: (id) => server.remove(id),
    })),

    command(ListNotes, async (ctx) => ({ notes: await ctx.get(Notes).list() })),
    command(AddNote, async (ctx, { text }) => ctx.get(Notes).add(text)),
    command(
      NewNote,
      async (ctx, { text }) => {
        const workbench = ctx.get(Workbench);
        let value = text;
        if (value === undefined) {
          const answer = await workbench
            .ask({
              title: await ctx.t("newNote.title", "New Note"),
              inputs: [{ name: "text", label: await ctx.t("newNote.text", "Text"), value: "" }],
              choices: [
                { id: "ok", label: await ctx.t("newNote.add", "Add"), variant: "primary" },
                { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
              ],
            })
            .catch((e: { code?: string; message?: string }) =>
              // no page sees the dialog: the caller gives the text instead
              e?.code === "unavailable" || String(e?.message).startsWith("unavailable")
                ? fail(NewNote, "unavailable", {})
                : Promise.reject(e),
            );
          if (answer.choice !== "ok") return { cancelled: true as const };
          value = String(answer.values.text ?? "");
        }
        if (!value.trim()) return fail(NewNote, "empty", {});
        const note = await ctx.get(Notes).add(value);
        // Undo removes the note it added (apps/notes' Undo)
        workbench.notify(
          "info",
          await ctx.t("newNote.added", "Note added: {text}", { text: note.text }),
          {
            actions: [
              {
                label: await ctx.t("newNote.undo", "Undo"),
                command: RemoveNote.id,
                args: { id: note.id },
              },
            ],
          },
        );
        return note;
      },
      {
        menu: [
          { menu: "file", group: "1", key: "Ctrl+Alt+N", icon: "file-plus" },
          { menu: STATUSBAR, title: "New Note", icon: "file-plus" },
        ],
      },
    ),
    command(RemoveNote, async (ctx, { id }) => {
      if (!(await ctx.get(Notes).remove(id))) return fail(RemoveNote, "not-found", { id });
      return { id };
    }),
    command(CopyNote, async (ctx, { id }) => {
      const note = (await ctx.get(Notes).list()).find((n) => n.id === id);
      if (!note) return fail(CopyNote, "not-found", { id });
      ctx
        .get(Workbench)
        .notify("info", await ctx.t("copied", "Copied: {text}", { text: note.text }));
      return { text: note.text };
    }),
    command(
      ShowNotes,
      async (ctx) => ({
        surfaceId: await ctx.get(Views).open({ id: NOTES_VIEW, type: NOTES_TYPE }),
      }),
      {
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
