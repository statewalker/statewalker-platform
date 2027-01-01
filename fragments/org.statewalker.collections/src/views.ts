// The two views: the collections of a member, and one collection, the editor of its file. The
// page asks for what they show, and changes it, with commands as its member (../client/client.tsx):
// a view is loaded as the runtime, which sees every file, and its data may reach an agent of the
// member. So it holds only the texts.

import { type Ctx, provide, viewType } from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import { FileContent } from "@statewalker/system.files/api";
import {
  COLLECTION_PANEL,
  COLLECTION_TYPE,
  COLLECTIONS_PANEL,
  COLLECTIONS_TYPE,
  CollectionsChanged,
  SUFFIX,
} from "./api.js";
import { CollectionEditor } from "./editor.js";

/** Whether `user` only reads here: their view leaves out what they may not do. */
const readsOnly = (ctx: Ctx, user: string) => {
  try {
    return !!user && ctx.runtime.member(user).level === "read";
  } catch {
    return false; // nobody's: the runtime's own view
  }
};

const formLabels = async (ctx: Ctx) => ({
  title: await ctx.t("view.title", "Title"),
  files: await ctx.t("view.files", "Documents and folders, one on each line (or none yet)"),
  hint: await ctx.t(
    "view.hint",
    "For example notes/papers, or notes/**/*.pdf. A line that starts with ! leaves out.",
  ),
  save: await ctx.t("view.save", "Save"),
  cancel: await ctx.t("view.cancel", "Cancel"),
});

export const views = () => [
  viewType({
    type: COLLECTIONS_TYPE,
    title: "Collections",
    icon: "library",
    place: [
      { beside: "system.explorer/explorer", side: "tab" },
      { zone: "side", width: 340 },
    ],
    on: [CollectionsChanged],
    data: ["reader", "rev", "labels"],
    async load(object, ctx) {
      // another one with each change: the page asks again
      object.data.rev = Number(object.data.rev ?? 0) + 1;
      object.data.reader = readsOnly(ctx, String(object.params?.user ?? ""));
      object.data.labels = {
        ...(await formLabels(ctx)),
        delete: await ctx.t("view.delete", "Delete"),
        new: await ctx.t("view.new", "New collection"),
        none: await ctx.t(
          "view.none",
          "No collections yet. A collection names the documents of one subject, to work with them alone.",
        ),
        loading: await ctx.t("view.loading", "Loading…"),
      };
    },
    components: () => [{ id: "root", component: COLLECTIONS_PANEL }],
  }),
  provide(CollectionEditor, {
    level: "resource",
    extensions: [SUFFIX],
    title: "Collection",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(COLLECTION_TYPE, resource.uri) }),
  }),
  viewType({
    type: COLLECTION_TYPE,
    title: "Collection",
    icon: "library",
    // `asks`: whether there are chats to ask about it in
    data: ["title", "uri", "rev", "labels", "asks"],
    async load(object, ctx) {
      const resource = ctx.workspace.resource(object.params.uri);
      object.data.title = resource.path;
      object.data.uri = resource.uri;
      object.data.asks = !!ctx.workspace.registry.command("org.statewalker.chat/new");
      // another one with each change of its file: the page asks again
      object.data.rev = (await resource.require(FileContent).bytes())
        ? Number(object.data.rev ?? 0) + 1
        : 0;
      object.data.labels = {
        ...(await formLabels(ctx)),
        addFiles: await ctx.t("view.addFiles", "Add files"),
        drop: await ctx.t("view.drop", "Files dropped here go to the collection's own folder."),
        sending: await ctx.t("view.sending", "Uploading {count} files…"),
        edit: await ctx.t("view.edit", "Change"),
        again: await ctx.t("view.again", "Refresh"),
        loading: await ctx.t("view.loading", "Loading…"),
        ask: await ctx.t("view.ask", "Ask about these documents"),
        summary: await ctx.t("view.summary", "Summary, written by the model"),
        nothing: await ctx.t("view.nothing", "{file}: no document found"),
        instead: await ctx.t("view.instead", "Take {file}"),
        documents: await ctx.t("view.documents", "Documents: {count}"),
        empty: await ctx.t(
          "view.empty",
          "No documents yet: drop files here, or add files, a web page or a text.",
        ),
        partial: await ctx.t("view.partial", "It has more documents than are listed here."),
        read: await ctx.t("state.read", "read"),
        reading: await ctx.t("state.reading", "being read"),
        waiting: await ctx.t("state.waiting", "not read yet"),
        unread: await ctx.t("state.unread", "can't be read"),
        off: await ctx.t("state.off", "left out of the search"),
        kind: await ctx.t("reason.kind", "holds no text"),
        scanned: await ctx.t("reason.scanned", "scanned: its pages hold no text"),
        size: await ctx.t("reason.size", "too large"),
        protected: await ctx.t("reason.protected", "protected by a password"),
        unreadable: await ctx.t("reason.unreadable", "its text can't be read here"),
        failed: await ctx.t("reason.failed", "could not be put into the index"),
      };
    },
    watches: watchesOwn,
    components: () => [
      column("root", ["head", "collection"]),
      ...editorHead(bind("/title")),
      { id: "collection", component: COLLECTION_PANEL },
    ],
  }),
];
