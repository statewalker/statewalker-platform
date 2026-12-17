// The notes commands: for the view's buttons, the menus, agents (MCP) and the JSON API alike. A
// command that would ask (New Note without a text) asks in a dialog, so a caller with no page
// gives the text instead.

import { type CommandScope, command, menu, Views, type Workspace } from "@statewalker/core.kernel";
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
  type Note,
  RemoveNote,
  ShowNotes,
} from "./api.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

/** After a change: the notes view, if open, reads again. */
async function refresh(workspace: Workspace) {
  const views = workspace.require(Views);
  if ((await views.list()).includes(NOTES_VIEW))
    views.reload(NOTES_VIEW).catch(() => {
      // closed meanwhile
    });
}

async function add(f: Link, scope: CommandScope, text: string): Promise<Note> {
  const t = await textsOf(scope.workspace);
  const trimmed = text.trim();
  if (!trimmed) throw new Error(t("error.empty", "A note cannot be empty"));
  const note = await f.server.add(trimmed);
  await refresh(scope.workspace);
  return note;
}

async function find(f: Link, scope: CommandScope, id: string): Promise<Note> {
  const note = (await f.server.list()).find((n) => n.id === id);
  if (note) return note;
  const t = await textsOf(scope.workspace);
  throw new Error(t("error.noNote", 'No note "{id}"', { id }));
}

export const commands = (f: Link) => [
  command(ListNotes, async () => ({ notes: await f.server.list() }), "List Notes"),
  command(AddNote, async (scope, { text }) => add(f, scope, String(text ?? "")), "Add Note"),
  command(
    NewNote,
    async (scope, { text }) => {
      const t = await textsOf(scope.workspace);
      let value = text;
      if (value === undefined) {
        const answer = await scope.workspace.require(Workbench).ask({
          title: t("newNote.title", "New Note"),
          inputs: [{ name: "text", label: t("newNote.text", "Text"), value: "" }],
          choices: [
            { id: "ok", label: t("newNote.add", "Add"), variant: "primary" },
            { id: "cancel", label: t("dialog.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "ok") return { cancelled: true as const };
        value = String(answer.values.text ?? "");
      }
      const note = await add(f, scope, value);
      // Undo removes the note it added (apps/notes' Undo)
      scope.workspace
        .require(Workbench)
        .notify("info", t("newNote.added", "Note added: {text}", { text: note.text }), {
          actions: [
            { label: t("newNote.undo", "Undo"), command: RemoveNote.id, args: { id: note.id } },
          ],
        });
      return note;
    },
    "New Note…",
  ),
  command(
    RemoveNote,
    async (scope, { id }) => {
      await find(f, scope, id);
      await f.server.remove(id);
      await refresh(scope.workspace);
      return { id };
    },
    "Remove Note",
  ),
  command(
    CopyNote,
    async (scope, { id }) => {
      const note = await find(f, scope, id);
      const t = await textsOf(scope.workspace);
      scope.workspace
        .require(Workbench)
        .notify("info", t("copied", "Copied: {text}", { text: note.text }));
      return { text: note.text };
    },
    "Copy Note",
  ),
  command(
    ShowNotes,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({ id: NOTES_VIEW, type: NOTES_TYPE }),
    }),
    "Notes",
  ),
];

export const menus = () => [
  menu(ShowNotes, { menu: "view", title: "Notes", group: "5", icon: "notebook-pen" }),
  menu(NewNote, {
    menu: "file",
    title: "New Note…",
    group: "1",
    key: "Ctrl+Alt+N",
    icon: "file-plus",
  }),
  menu(NewNote, { menu: STATUSBAR, title: "New Note", icon: "file-plus" }),
  // says which view is in front, as apps/notes' status item did
  menu(ShowNotes, { menu: STATUSBAR, title: "Notes view", align: "end", when: [NOTES_VIEW] }),
  menu(ShowNotes, { menu: ACTIVITYBAR, title: "Notes", icon: "notebook-pen" }),
];
