// The notes view: one object per member, with the notes they may read. It lists them as the
// settings "Sort" and "Copy buttons" say, in the interface language; its rows open, remove and copy. It
// reads the notes through `Notes`, and reloads when they change (`on: [NotesChanged]`), whoever
// changed them. Its tab's title and icon are the view type's.

import type { Ctx, Provider, Workspace } from "@statewalker/core.sdk";
import { Views, viewType } from "@statewalker/core.sdk";
import { act, bind, column, list, row, text } from "@statewalker/core.sdk/a2ui";
import type { View } from "@statewalker/core.sdk/views";
import { plainLine } from "@statewalker/system.files/addresses";
import { OpenFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { OUTLINE_TYPE } from "@statewalker/system.workbench/api";
import {
  AddNote,
  CopyNote,
  LINKS_OF,
  LINKS_OF_TYPE,
  LINKS_PANEL,
  LINKS_TYPE,
  LinksChanged,
  MAP_PANEL,
  MAP_TYPE,
  NOTES_TYPE,
  type Note,
  type NoteAction,
  NoteActions,
  Notes,
  NotesChanged,
  notesViewOf,
  RemoveNote,
  TAGS_PANEL,
  TAGS_TYPE,
} from "./api.js";
import { LABELS } from "./labels.js";
import { watchLinks } from "./links.js";
import { isFile, seenBy, watchNotes } from "./quick.js";

const sorted = (notes: Note[], sort: string) =>
  sort === "alphabetical"
    ? [...notes].sort((a, b) => a.text.localeCompare(b.text))
    : [...notes].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id, "en", { numeric: true }));

/** A note in the list: its beginning when it is long, in the words its page shows. */
const excerpt = (text: string) => {
  const words = text.slice(0, 1000).split("\n").map(plainLine).join("\n");
  return words.length > 280 ? `${words.slice(0, 279)}…` : words;
};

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

export const notesView = viewType({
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
    "open",
    "status",
    "labels",
  ],
  async load(object, ctx) {
    const { workspace } = ctx;
    watchNotes(workspace);
    let failure = "";
    const [all, sort, copyButtons] = await Promise.all([
      // a folder out of reach (a storage not connected) says why, and the view stays
      ctx
        .get(Notes)
        .list()
        .catch((e: unknown) => {
          failure = String((e as Error)?.message ?? e);
          return [] as Note[];
        }),
      ctx.setting<"added" | "alphabetical">("sort"),
      ctx.setting<boolean>("copy-buttons"),
    ]);
    const { user } = object.params;
    // it loads as the runtime, which reads every file
    const notes = typeof user === "string" ? seenBy(workspace, user, all) : all;
    object.data.notes = sorted(notes, String(sort)).map((n) => ({ ...n, text: excerpt(n.text) }));
    object.data.empty = notes.length ? "" : failure || (await ctx.t("view.empty", "No notes yet"));
    object.data.open = await ctx.t("view.open", "Open");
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
      addNote: await ctx.t("view.addNote", "Add Note"),
      placeholder: await ctx.t("view.placeholder", "Write a note"),
      keys: await ctx.t("view.keys", "Ctrl+Enter adds it."),
    };
  },
  components: () => [
    column("root", ["title", "composer", "empty", "withCopy", "withoutCopy", "actions", "status"]),
    text("title", bind("/title"), "h4"),
    // the client half's component: CodeMirror to write a note, sent back by `add`
    { id: "composer", component: "NoteEditor" },
    text("empty", bind("/empty"), "caption"),
    list("withCopy", "note", "/withCopy"),
    row("note", ["note.text", "note.open", "note.copy", "note.remove"]),
    text("note.text", bind("text")),
    ...act("note.open", bind("/open"), "open", { id: bind("id") }),
    ...act("note.copy", bind("/copy"), "copy", { id: bind("id") }),
    ...act("note.remove", bind("/remove"), "remove", { id: bind("id") }),
    list("withoutCopy", "bare", "/withoutCopy"),
    row("bare", ["bare.text", "bare.open", "bare.remove"]),
    text("bare.text", bind("text")),
    ...act("bare.open", bind("/open"), "open", { id: bind("id") }),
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
      const user = ctx.caller && ctx.runtime.principal({ caller: ctx.caller }).user;
      object.data.status = action
        ? (await action.run(await ctx.get(Notes).list(), { get: (token) => ctx.get(token), user }))
            .message
        : `No action "${String(input.key)}"`;
    },
    /** Opens a note's file. In an application with no project there is none. */
    async open({ object, input, ctx }) {
      const id = String(input.id);
      if (isFile(id)) await ctx.runtime.run(OpenFile, { path: id });
      else object.data.status = await ctx.t("view.noFile", "This note is not a file");
    },
    async remove({ input, ctx }) {
      await ctx.runtime.run(RemoveNote, { id: String(input.id) });
    },
    async copy({ input, ctx }) {
      await ctx.runtime.run(CopyNote, { id: String(input.id) });
    },
  },
});

/** What draws the links, tags or map of notes. Its data holds nothing of them: its component asks for
 * them, as its member, and again when `rev` changes. */
const asking = {
  on: [LinksChanged],
  data: ["rev", "labels"],
  async load(object: View, ctx: Ctx) {
    watchLinks(ctx);
    object.data.rev = Number(object.data.rev ?? 0) + 1;
    object.data.labels = Object.fromEntries(
      await Promise.all(
        Object.entries(LABELS).map(async ([key, english]) => [key, await ctx.t(key, english)]),
      ),
    );
  },
};

/** A panel that follows what is worked in, one per member. */
const panel = (type: string, title: string, icon: string, component: string) =>
  viewType({
    ...asking,
    type,
    title,
    icon,
    // right of the document, a tab with what else follows it
    place: [
      ...[LINKS_TYPE, TAGS_TYPE, MAP_TYPE, OUTLINE_TYPE]
        .filter((other) => other !== type)
        .map((beside) => ({ beside, side: "tab" as const })),
      { zone: "aside", width: 280 },
    ],
    components: () => [{ id: "root", component }],
  });
/** The Links panel's content, for one note. */
export const linksOfView = viewType({
  ...asking,
  type: LINKS_OF_TYPE,
  title: "Links",
  icon: "link",
  data: [...asking.data, "uri"],
  async load(object, ctx) {
    object.data.uri = object.params.uri;
    await asking.load(object, ctx);
  },
  components: () => [{ id: "root", component: LINKS_OF }],
});
export const linksView = panel(LINKS_TYPE, "Links", "link", LINKS_PANEL);
export const tagsView = panel(TAGS_TYPE, "Tags", "tag", TAGS_PANEL);
export const mapView = panel(MAP_TYPE, "Map of links", "waypoints", MAP_PANEL);

/** Opens the caller's own panel of `type`. */
const showPanel = (type: string, name: string) => async (ctx: Ctx) => {
  const user = ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";
  const id = `${name}-${encodeURIComponent(user)}`;
  return {
    surfaceId: await ctx.get(Views).open({ id, type, params: user ? { user } : {} }),
  };
};
/** Opens the caller's own notes view. */
export const showNotes = async (ctx: Ctx) => {
  const user = ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";
  return {
    surfaceId: await ctx.get(Views).open({
      id: notesViewOf(user),
      type: NOTES_TYPE,
      params: user ? { user } : {},
    }),
  };
};
export const showLinks = showPanel(LINKS_TYPE, "note-links");
export const showTags = showPanel(TAGS_TYPE, "note-tags");
export const showMap = showPanel(MAP_TYPE, "note-map");
