// The TypeScript editor: an editor of a TypeScript or JavaScript file, above the files fragment's
// text editor. A view object per file (core.host), as the text editor's: its text is a
// field every connection shares (a draft), Save (or a pause in typing) writes it through
// `FileContent`, a write from anywhere reloads it. Its client half (client/client.ts) draws it on
// CodeMirror with completions, problems and hover from this fragment's commands.

import { Access, declare, nameOf, provide, type View, viewType } from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorConflict,
  editorHead,
  text,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { FileContent, ProjectFiles } from "@statewalker/system.files/api";
import { baseMayMove, newBase } from "@statewalker/system.files/baseline";
import { textEditorRef } from "@statewalker/system.files/editor-text";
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
    create: (resource) => ({ open: () => textEditorRef(EDITOR, resource) }),
  }),
  viewType({
    type: EDITOR,
    fields: ["text"],
    texts: ["text"],
    data: ["uri", "title", "status", "labels", "options", "locked"],
    async load(object, ctx) {
      object.data.labels = {
        conflict: await ctx.t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: await ctx.t("editor.keepMine", "Keep mine"),
        newName: await ctx.t("editor.newName", "New name"),
        rename: await ctx.t("editor.rename", "Rename"),
        takeTheirs: await ctx.t("editor.takeTheirs", "Take theirs"),
      };
      const resource = ctx.workspace.resource(object.params.uri);
      object.data.uri = resource.uri;
      object.data.title = resource.path;
      object.data.options = { base: newBase() };
      object.data.status ??= "";
      object.data.locked = resource.mount.require(ProjectFiles).readOnly;
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    on: [baseMayMove],
    watches: watchesOwn,
    autosave: "save",
    components: (object) => [
      column("root", ["head", "conflict", "body", "status"]),
      ...editorHead(bind("/title")),
      ...editorConflict(),
      {
        id: "body",
        component: TYPESCRIPT_EDITOR,
        text: bind("/text"),
        base: bind("/options/base"),
        uri: object.params.uri,
        newName: bind("/labels/newName"),
        rename: bind("/labels/rename"),
      },
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async save({ object, ctx }) {
        ctx.get(Access).assert(object.params.uri, "write", ctx);
        await ctx.workspace
          .resource(object.params.uri)
          .require(FileContent)
          .write(object.fields.text);
        object.data.status = await ctx.t("editor.saved", "Saved {name}", {
          name: nameOf(object.params.uri),
        });
      },
    },
  }),
];
