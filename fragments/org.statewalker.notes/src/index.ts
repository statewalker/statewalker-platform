// The notes fragment's runtime half (statewalker-root#831, N1), in the fragment declaration API
// (ADR fragment-declaration-api, statewalker/statewalker-root#1012): quick notes, each a
// Markdown file, reached only through its `Notes` adapter (quick.ts), which acts as each call's
// caller; one declaration per command, with its menu items and key; the notes view (views.ts),
// reloaded by the typed change the server part announces; two settings; its texts (English here,
// other languages in sidecars). Its contributions are data (an array). It never imports the
// server part (src/server.ts, the `./server` entry): the host pairs the two halves. Its client
// half only defines NoteEditor (client/client.tsx): the view's tab is the view type's.

import {
  adapter,
  command,
  defineFragment,
  fail,
  filling,
  isFailed,
  provide,
  setting,
  settingsGroup,
  Views,
  via,
} from "@statewalker/core.sdk";
import { isNote } from "@statewalker/system.files/addresses";
import { BELOW_FILE, Delete, OpenFile, RestoreFromTrash } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ACTIVITYBAR, HelpSource, STATUSBAR, Workbench } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  AddNote,
  CopyNote,
  DailyNote,
  ID,
  LINKS_OF,
  LINKS_OF_TYPE,
  LINKS_PANEL,
  ListLinks,
  ListMentions,
  ListNotes,
  ListTagged,
  ListTags,
  MAP_PANEL,
  MapLinks,
  NewNote,
  Notes,
  type NotesApi,
  RemoveNote,
  RestoreNote,
  ShowLinks,
  ShowLinksOf,
  ShowMap,
  ShowNotes,
  ShowTags,
  TAGS_PANEL,
} from "./api.js";
import { DAILY_FOLDER, DAILY_TEMPLATE, openDaily } from "./daily.js";
import { notesHelp } from "./help.js";
import {
  followFrom,
  indexed,
  linksOf,
  linksStep,
  mentionsOf,
  noteMoves,
  UPDATE_LINKS,
} from "./links.js";
import { mapOf } from "./map.js";
import { isFile, NOTES_FOLDER, quickNotes } from "./quick.js";
import type { server } from "./server.js";
import { taggedWith, tagsOf, tagsStep } from "./tags.js";
import {
  linksOfView,
  linksView,
  mapView,
  notesView,
  showLinks,
  showMap,
  showNotes,
  showTags,
  tagsView,
} from "./views.js";

/** The setting: the links of a note under its text. */
const LINKS_BELOW = "links-below";

/** A note in a few words: its first line that says something, at most 80 characters. */
const firstWords = (text: string) => {
  const line = text.split("\n").find((l) => /[\p{L}\p{N}]/u.test(l)) ?? text;
  const said = line.replace(/^[#>\s*-]+/, "").trim();
  return said.length > 80 ? `${said.slice(0, 79)}…` : said;
};

export default defineFragment({
  id: ID,
  title: "Notes",
  settings: {
    sort: "added",
    "copy-buttons": true,
    [UPDATE_LINKS]: true,
    [LINKS_BELOW]: false,
    [NOTES_FOLDER]: "Quick notes",
    [DAILY_FOLDER]: "Daily",
    [DAILY_TEMPLATE]: "",
  },
  requires: [L10n, Views, Workbench],
  // the links of files that move are followed on, whichever workspace the runtime has by then
  start: (scope) => followFrom(scope),
  // its client half: NoteEditor (client/client.tsx) and the panels that follow the note worked in
  client: {
    source: "../client/client.tsx",
    components: ["NoteEditor", LINKS_PANEL, LINKS_OF, TAGS_PANEL, MAP_PANEL],
  },
  contributes: [
    // the notes: files, read and written as the caller; the server part keeps the rest
    adapter<NotesApi, typeof server>(Notes, quickNotes),

    command(ListNotes, async (ctx) => ({ notes: await ctx.get(Notes).list() })),
    // a pure forward: no handler; still run here, through the adapter, as the caller
    command(AddNote, via(Notes, "add"), { args: ({ text }) => [text] }),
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
        await offerUndo(
          ctx,
          await ctx.t("newNote.added", "Note added: {text}", { text: firstWords(note.text) }),
          RemoveNote,
          { id: note.id, confirm: false },
          isFile(note.id)
            ? [
                {
                  label: await ctx.t("newNote.open", "Open"),
                  command: OpenFile.id,
                  args: { path: note.id },
                },
              ]
            : [],
        );
        return note;
      },
      {
        menu: [
          { menu: "file", group: "new", order: 2, key: "Ctrl+Alt+N", icon: "file-plus" },
          { menu: STATUSBAR, title: "New Note…", icon: "file-plus" },
        ],
      },
    ),
    command(RemoveNote, async (ctx, { id, confirm = true }) => {
      const note = (await ctx.get(Notes).list()).find((n) => n.id === id);
      if (!note) return fail(RemoveNote, "not-found", { id });
      if (
        confirm &&
        !(await confirmed(ctx, {
          title: await ctx.t("remove.title", "Remove the note “{text}”?", {
            text: firstWords(note.text),
          }),
          undo: true,
          yes: await ctx.t("remove.yes", "Remove Note"),
        }))
      )
        return { cancelled: true as const };
      const said = await ctx.t("removed", "Note removed: {text}", { text: firstWords(note.text) });
      if (isFile(id)) {
        // to the trash as any other file, where it is for 30 days after Undo is gone
        const gone = await ctx.runtime.run(Delete, { uri: id, confirm: false, notice: false });
        const refs = "trashed" in gone ? gone.trashed : undefined;
        if (refs?.length) await offerUndo(ctx, said, RestoreFromTrash, { refs });
        else await offerUndo(ctx, said, RestoreNote, { ...note });
        return { id };
      }
      const removed = await ctx.get(Notes).remove(id);
      if (isFailed(removed)) return fail(RemoveNote, "not-found", { id });
      await offerUndo(ctx, said, RestoreNote, { ...removed });
      return { id };
    }),
    command(RestoreNote, (ctx, note) => ctx.get(Notes).restore(note)),
    command(CopyNote, async (ctx, { id }) => {
      const note = (await ctx.get(Notes).list()).find((n) => n.id === id);
      if (!note) return fail(CopyNote, "not-found", { id });
      // a note may be hidden from another member: its text is for whoever copied it alone
      const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
      ctx
        .get(Workbench)
        .notify(
          "info",
          await ctx.t("copied", "Copied: {text}", { text: firstWords(note.text) }),
          user ? { user } : {},
        );
      return { text: note.text };
    }),
    command(ShowNotes, showNotes, {
      menu: [
        { menu: "view", icon: "notebook-pen" },
        { menu: ACTIVITYBAR, icon: "notebook-pen" },
      ],
    }),

    notesView,
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => notesHelp }) }),

    // what links to what, kept by the build fragment's chain where the application has it
    linksStep,
    noteMoves,
    command(ListLinks, (ctx, { uri }) =>
      indexed(ctx.workspace) ? linksOf(ctx, uri) : fail(ListLinks, "no-index", {}),
    ),
    command(ListMentions, (ctx, { uri }) =>
      indexed(ctx.workspace) ? mentionsOf(ctx, uri) : fail(ListMentions, "no-index", {}),
    ),
    command(ShowLinks, showLinks, {
      menu: { menu: "view", order: 3, icon: "link" },
    }),
    linksView,
    command(ShowLinksOf, async (ctx, { uri }) =>
      indexed(ctx.workspace)
        ? {
            surfaceId: await ctx.get(Views).open({
              id: `links-of:${uri}`,
              type: LINKS_OF_TYPE,
              params: { uri },
            }),
          }
        : fail(ShowLinksOf, "no-index", {}),
    ),
    linksOfView,
    // under each note in its editor, when the setting says so
    filling(ShowLinksOf, {
      slot: BELOW_FILE,
      args: async ({ params }, ctx) => {
        const uri = String(params.uri);
        const shown = isNote(uri) && indexed(ctx.workspace);
        return shown && (await ctx.setting<boolean>(LINKS_BELOW)) ? { uri } : undefined;
      },
    }),

    tagsStep,
    command(ListTags, (ctx, { uri }) =>
      indexed(ctx.workspace) ? tagsOf(ctx, uri) : fail(ListTags, "no-index", {}),
    ),
    command(ListTagged, (ctx, { uri, tag }) =>
      indexed(ctx.workspace) ? taggedWith(ctx, uri, tag) : fail(ListTagged, "no-index", {}),
    ),
    command(ShowTags, showTags, {
      menu: { menu: "view", order: 4, icon: "tag" },
    }),
    tagsView,

    command(MapLinks, (ctx, { uri }) =>
      indexed(ctx.workspace) ? mapOf(ctx, uri) : fail(MapLinks, "no-index", {}),
    ),
    command(ShowMap, showMap, {
      menu: { menu: "view", order: 5, icon: "waypoints" },
    }),
    mapView,

    command(DailyNote, (ctx, { date }) => openDaily(ctx, date), {
      menu: { menu: "file", group: "new", order: 3, icon: "calendar-days", page: "today" },
    }),

    settingsGroup({ id: "notes", title: "Notes", icon: "notebook-pen", order: 20 }),
    setting({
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
    setting({
      key: "copy-buttons",
      was: ["copyButtons"],
      group: "notes",
      title: "Copy buttons",
      description: "A Copy button on each note",
      type: "boolean",
    }),
    setting({
      key: UPDATE_LINKS,
      group: "notes",
      title: "Update links when files move",
      description:
        "Changes the links to a file, in the notes you may write, when you rename or move it",
      type: "boolean",
    }),
    setting({
      key: LINKS_BELOW,
      group: "notes",
      title: "Links under each note",
      description: "Shows under a note's text what links to it, what it links to and who names it",
      type: "boolean",
    }),
    setting({
      key: NOTES_FOLDER,
      group: "notes",
      title: "Folder of the quick notes",
      description: "Where each note is a Markdown file, in the first project",
      type: "string",
    }),
    setting({
      key: DAILY_FOLDER,
      group: "notes",
      title: "Folder of the daily notes",
      description: "Where Today's Note keeps a file for each day, in the first project",
      type: "string",
    }),
    setting({
      key: DAILY_TEMPLATE,
      group: "notes",
      title: "Template of the daily notes",
      description: "A Markdown file a new daily note starts as; {{date}} in it becomes the day",
      type: "string",
    }),
  ],
});
