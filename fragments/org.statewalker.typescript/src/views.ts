// The TypeScript editor: an editor of a TypeScript or JavaScript file, above the files fragment's
// text editor. A view object per file (core.app-runtime), as the text editor's: its text is a
// field every connection shares (a draft), Save (or a pause in typing) writes it through
// `FileContent`, a write from anywhere reloads it. Its client half (client/client.ts) draws it on
// CodeMirror with completions, problems and hover from this fragment's commands.

import { Access, declare, provide, type View, viewType } from "@statewalker/core.kernel";
import {
  act,
  bind,
  column,
  Editor,
  editorConflict,
  editorHead,
  editorRef,
  row,
  text,
  watchesOwn,
} from "@statewalker/core.kernel/a2ui";
import type { ViewRef } from "@statewalker/core.kernel/views";
import { FileContent } from "@statewalker/system.files/api";
import { ID, TYPESCRIPT_EDITOR } from "./api.js";

const EditorView = declare(ID).adapter<View<ViewRef>>("editor");
const EDITOR = EditorView.id;

/** The files it edits: TypeScript and JavaScript modules, with JSX. */
export const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

export const views = () => [
  provide(EditorView, {
    level: "resource",
    extensions: EXTENSIONS,
    title: "TypeScript Editor",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(EDITOR, resource.uri) }),
  }),
  viewType({
    type: EDITOR,
    fields: ["text"],
    data: ["uri", "title", "status", "labels"],
    async load(object, ctx) {
      object.data.labels = {
        save: await ctx.t("editor.save", "Save"),
        conflict: await ctx.t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: await ctx.t("editor.keepMine", "Keep mine"),
        takeTheirs: await ctx.t("editor.takeTheirs", "Take theirs"),
      };
      const resource = ctx.workspace.resource(object.params.uri);
      object.data.uri = resource.uri;
      object.data.title = resource.path;
      object.data.status ??= "";
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    watches: watchesOwn,
    autosave: "save",
    components: (object) => [
      column("root", ["head", "conflict", "body", "actions", "status"]),
      ...editorHead(bind("/title")),
      ...editorConflict(),
      { id: "body", component: TYPESCRIPT_EDITOR, text: bind("/text"), uri: object.params.uri },
      row("actions", ["save"]),
      act("save", bind("/labels/save"), "save", {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async save({ object, ctx }) {
        ctx.get(Access).assert(object.params.uri, "write", ctx);
        await ctx.workspace
          .resource(object.params.uri)
          .require(FileContent)
          .write(object.fields.text);
        object.data.status = await ctx.t("editor.saved", "Saved {uri}", { uri: object.params.uri });
      },
    },
  }),
];
