// The notes view: one object per runtime, every connection sees it. It lists the notes as the
// settings "Sort" and "Copy buttons" say, in the interface language; its rows remove and copy.

import { act, bind, column, list, row, text } from "@statewalker/core.a2ui";
import { viewType } from "@statewalker/core.kernel";
import { CopyNote, NOTES_TYPE, type Note, RemoveNote } from "./api.js";
import { textsOf } from "./commands.js";
import type { Link } from "./server.js";

const sorted = (notes: Note[], sort: string) =>
  sort === "alphabetical"
    ? [...notes].sort((a, b) => a.text.localeCompare(b.text))
    : [...notes].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id, "en", { numeric: true }));

export const views = (f: Link) => [
  viewType({
    type: NOTES_TYPE,
    data: ["title", "notes", "empty", "copyButtons", "copy", "remove", "status"],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const [notes, sort, copyButtons] = await Promise.all([
        f.server.list(),
        f.setting(workspace, "sort"),
        f.setting(workspace, "copyButtons"),
      ]);
      object.data.title = t("view.title", "Notes");
      object.data.notes = sorted(notes, String(sort));
      object.data.empty = notes.length ? "" : t("view.empty", "No notes yet");
      object.data.copyButtons = copyButtons !== false;
      object.data.copy = t("view.copy", "Copy");
      object.data.remove = t("view.remove", "Remove");
      object.data.status ??= "";
    },
    components: (object) => [
      column("root", ["title", "empty", "notes", "status"]),
      text("title", bind("/title"), "h4"),
      text("empty", bind("/empty"), "caption"),
      list("notes", "note", "/notes"),
      row("note", [
        "note.text",
        ...(object.data.copyButtons === false ? [] : ["note.copy"]),
        "note.remove",
      ]),
      text("note.text", bind("text")),
      ...act("note.copy", bind("/copy"), "copy", { id: bind("id") }),
      ...act("note.remove", bind("/remove"), "remove", { id: bind("id") }),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async remove({ input, scope }) {
        await scope.runtime.run(RemoveNote, { id: String(input.id) });
      },
      async copy({ input, scope }) {
        await scope.runtime.run(CopyNote, { id: String(input.id) });
      },
    },
  }),
];
