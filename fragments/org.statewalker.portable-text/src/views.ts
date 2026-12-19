// The rich-text editor of Markdown files: an "editor" view for text/markdown at priority -5
// (after the Markdown editor, before the text editor; the setting "Markdown editor" or Open With
// picks it), and its view object, the same shape as the Markdown editor's: the Markdown is a
// draft field every connection shares, Save (or a pause in typing) writes it, a write from anywhere reloads it.

import { Access, adapterToken, provide, type View, viewType } from "@statewalker/core.kernel";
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
import { L10n } from "@statewalker/system.l10n/api";
import { ID as PORTABLE_TEXT, RICH_TEXT_EDITOR } from "./api.js";

const EDITOR = `${PORTABLE_TEXT}/editor`;
const RichText = adapterToken<View<ViewRef>>(EDITOR);

export const views = () => [
  provide(RichText, {
    level: "resource",
    mime: ["text/markdown"],
    extensions: [".md", ".markdown"],
    title: "Rich Text (Portable Text)",
    view: Editor,
    priority: -5,
    create: (resource) => ({ open: async () => editorRef(EDITOR, resource.uri) }),
  }),
  viewType({
    type: EDITOR,
    fields: ["text"],
    data: ["title", "status", "labels"],
    async load(object, { workspace }) {
      const t = await workspace.require(L10n).translator(PORTABLE_TEXT);
      object.data.labels = {
        save: t("editor.save", "Save"),
        placeholder: t("editor.placeholder", "Start writing…"),
        conflict: t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: t("editor.keepMine", "Keep mine"),
        takeTheirs: t("editor.takeTheirs", "Take theirs"),
      };
      const resource = workspace.resource(object.params.uri);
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
      {
        id: "body",
        component: RICH_TEXT_EDITOR,
        text: bind("/text"),
        uri: object.params.uri,
        placeholder: bind("/labels/placeholder"),
      },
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
        const t = await scope.workspace.require(L10n).translator(PORTABLE_TEXT);
        object.data.status = t("editor.saved", "Saved {uri}", { uri: object.params.uri });
      },
    },
  }),
];
