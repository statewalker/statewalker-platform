// The editor of last resort: any resource as text (CodeMirror, the client half's CodeEditor, in
// the file's language), below every other editor. A view object
// per resource (src/views): its text is a field every connection shares (a draft: the last writer
// wins), Save (or a pause in typing) writes it through `FileContent`, and a write from anywhere reloads it.

import {
  act,
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  row,
  text,
  watchesOwn,
} from "@statewalker/core.a2ui";
import { Access, adapterToken, provide, type View, viewType } from "@statewalker/core.kernel";
import type { ViewRef } from "../../src/views/runtime-views.ts";
import { L10n } from "../system.l10n/api.ts";
import { CODE_EDITOR, ID as FILES, FileContent } from "./api.ts";

const TEXT_EDITOR = `${FILES}/text-editor`;
const TextEditor = adapterToken<View<ViewRef>>(TEXT_EDITOR);

export const views = () => [
  provide(TextEditor, {
    level: "resource",
    title: "Text Editor",
    view: Editor,
    priority: -10,
    create: (resource) => ({ open: async () => editorRef(TEXT_EDITOR, resource.uri) }),
  }),
  viewType({
    type: TEXT_EDITOR,
    fields: ["text"],
    data: ["uri", "title", "status", "labels"],
    async load(object, { workspace }) {
      const t = await workspace.require(L10n).translator(FILES);
      object.data.labels = { body: t("editor.body", "Text"), save: t("editor.save", "Save") };
      const resource = workspace.resource(object.params.uri);
      object.data.uri = resource.uri;
      object.data.title = `${resource.path} (${resource.mime})`;
      object.data.status ??= "";
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    watches: watchesOwn,
    autosave: "save",
    components: (object) => [
      column("root", ["head", "body", "actions", "status"]),
      ...editorHead(bind("/title")),
      { id: "body", component: CODE_EDITOR, text: bind("/text"), uri: object.params.uri },
      row("actions", ["save"]),
      act("save", bind("/labels/save"), "save", {}, "primary"),
      text("status", bind("/status"), "caption"),
    ],
    actions: {
      async save({ object, scope }) {
        scope.workspace.require(Access).assert(object.params.uri, "write", scope);
        await scope.workspace
          .resource(object.params.uri)
          .require(FileContent)
          .write(object.fields.text);
        const t = await scope.workspace.require(L10n).translator(FILES);
        object.data.status = t("editor.saved", "Saved {uri}", { uri: object.params.uri });
      },
    },
  }),
];
