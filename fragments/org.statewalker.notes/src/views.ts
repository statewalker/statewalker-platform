// The notes view: one object per runtime, every connection sees it. It lists the notes as the
// settings "Sort" and "Copy buttons" say, in the interface language; its rows remove and copy. It
// reads the notes through `Notes`, and reloads when they change (`on: [NotesChanged]`), whoever
// changed them. Its tab's title and icon are the view type's.

import type { FragmentLink, Provider, Workspace } from "@statewalker/core.kernel";
import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, list, row, text } from "@statewalker/core.kernel/a2ui";
import { L10n } from "@statewalker/system.l10n/api";
import {
  AddNote,
  CopyNote,
  NOTES_TYPE,
  type Note,
  type NoteAction,
  NoteActions,
  Notes,
  NotesChanged,
  RemoveNote,
} from "./api.js";
import type { Settings, server } from "./server.js";

const sorted = (notes: Note[], sort: string) =>
  sort === "alphabetical"
    ? [...notes].sort((a, b) => a.text.localeCompare(b.text))
    : [...notes].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id, "en", { numeric: true }));

/** The actions other fragments provide on the workspace (notes' actions point), each with its
 * key: its fragment and its place among that fragment's actions (`<fragment id>#<n>`), so two
 * actions of one fragment are two buttons. */
const actionsOf = (workspace: Workspace): { key: string; provider: Provider }[] => {
  const seen = new Map<string, number>();
  return workspace.registry.match(workspace, NoteActions.id).map((provider) => {
    const n = seen.get(provider.source) ?? 0;
    seen.set(provider.source, n + 1);
    return { key: `${provider.source}#${n}`, provider };
  });
};

export const views = (f: FragmentLink<typeof server, Settings>) =>
  viewType({
    type: NOTES_TYPE,
    title: "Notes",
    icon: "notebook-pen",
    on: [NotesChanged],
    data: [
      "notes",
      "withCopy",
      "withoutCopy",
      "empty",
      "copyButtons",
      "copy",
      "remove",
      "actions",
      "status",
      "labels",
    ],
    async load(object, ctx) {
      const { workspace } = ctx;
      const [notes, sort, copyButtons] = await Promise.all([
        ctx.get(Notes).list(),
        f.setting(workspace, "sort"),
        f.setting(workspace, "copy-buttons"),
      ]);
      object.data.notes = sorted(notes, String(sort));
      object.data.empty = notes.length ? "" : await ctx.t("view.empty", "No notes yet");
      object.data.copyButtons = copyButtons !== false;
      // the components are sent once, when the surface opens: both rows stay defined, and the
      // setting decides which list the notes fill
      object.data.withCopy = object.data.copyButtons ? object.data.notes : [];
      object.data.withoutCopy = object.data.copyButtons ? [] : object.data.notes;
      object.data.copy = await ctx.t("view.copy", "Copy");
      object.data.remove = await ctx.t("view.remove", "Remove");
      const l10n = ctx.get(L10n);
      object.data.actions = await Promise.all(
        actionsOf(workspace).map(async ({ key, provider: p }) => ({
          key,
          title: (await l10n.translator(p.source))(`providers.${p.id}`, p.title ?? p.source),
        })),
      );
      object.data.status ??= "";
      // NoteEditor's (the client half's)
      object.data.labels = {
        add: await ctx.t("view.add", "Add"),
        placeholder: await ctx.t("view.placeholder", "Write a note"),
      };
    },
    components: () => [
      column("root", [
        "title",
        "composer",
        "empty",
        "withCopy",
        "withoutCopy",
        "actions",
        "status",
      ]),
      text("title", bind("/title"), "h4"),
      // the client half's component: CodeMirror to write a note, sent back by `add`
      { id: "composer", component: "NoteEditor" },
      text("empty", bind("/empty"), "caption"),
      list("withCopy", "note", "/withCopy"),
      row("note", ["note.text", "note.copy", "note.remove"]),
      text("note.text", bind("text")),
      ...act("note.copy", bind("/copy"), "copy", { id: bind("id") }),
      ...act("note.remove", bind("/remove"), "remove", { id: bind("id") }),
      list("withoutCopy", "bare", "/withoutCopy"),
      row("bare", ["bare.text", "bare.remove"]),
      text("bare.text", bind("text")),
      ...act("bare.remove", bind("/remove"), "remove", { id: bind("id") }),
      list("actions", "action", "/actions"),
      ...act("action", bind("title"), "action", { key: bind("key") }),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      /** A note written in the NoteEditor. */
      async add({ input, ctx }) {
        await ctx.runtime.run(AddNote, { text: String(input.text ?? "") });
      },
      /** Runs another fragment's action with the notes, as the connection's caller; its message
       * shows in the status. */
      async action({ object, input, ctx }) {
        const found = actionsOf(ctx.workspace).find((a) => a.key === input.key);
        const action = found?.provider.create(ctx.workspace) as NoteAction | undefined;
        object.data.status = action
          ? (await action.run(await ctx.get(Notes).list(), ctx)).message
          : `No action "${String(input.key)}"`;
      },
      async remove({ input, ctx }) {
        await ctx.runtime.run(RemoveNote, { id: String(input.id) });
      },
      async copy({ input, ctx }) {
        await ctx.runtime.run(CopyNote, { id: String(input.id) });
      },
    },
  });
