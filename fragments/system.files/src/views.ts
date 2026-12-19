// The editor of last resort: any resource as text (CodeMirror, the client half's CodeEditor, in
// the file's language), below every other editor. A view object
// per resource (core.app-runtime): its text is a field every connection shares (a draft: the last writer
// wins), Save (or a pause in typing) writes it through `FileContent`, and a write from anywhere reloads it.

import {
  Access,
  adapterToken,
  provide,
  type Rendition,
  ResourceView,
  type View,
  viewType,
} from "@statewalker/core.kernel";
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
import { L10n } from "@statewalker/system.l10n/api";
import { CODE_EDITOR, ID as FILES, FileContent, Text } from "./api.js";

const TEXT_EDITOR = `${FILES}/text-editor`;
const TextEditor = adapterToken<View<ViewRef>>(TEXT_EDITOR);
const TextOf = adapterToken<View<Rendition & { body: string }>>(`${FILES}/text`);
/** A read-only viewer of what a view URI gives (statewalker-root#705). */
export const RENDITION_VIEWER = `${FILES}/rendition-viewer`;

/** A name whose extension tells the code editor the language of a rendition's MIME type. */
const NAMES: Record<string, string> = {
  "text/javascript": "view.js",
  "text/typescript": "view.ts",
  "text/markdown": "view.md",
  "text/html": "view.html",
  "text/css": "view.css",
};

const shown = (r: Rendition) =>
  typeof r.body === "string"
    ? r.body
    : r.body instanceof Uint8Array
      ? `${r.mime}, ${r.body.length} bytes`
      : JSON.stringify(r.body, null, 2);

export const views = () => [
  provide(TextOf, {
    level: "resource",
    mime: ["text/*", "application/json"],
    view: Text,
    cache: true,
    create: (resource) => ({
      open: async () => ({
        mime: resource.mime,
        body: (await resource.require(FileContent).text()) ?? "",
      }),
    }),
  }),
  viewType({
    type: RENDITION_VIEWER,
    data: ["title", "text", "name"],
    async load(object, { workspace }) {
      const view = workspace.resolve(object.params.uri);
      if (!(view instanceof ResourceView)) throw new Error(`Not a view URI: ${object.params.uri}`);
      const rendition = (await view.open()) as Rendition;
      // a view under a fragment's id shows its own name ("org.statewalker.javascript.minified" -> "minified")
      object.data.title = `${view.resource.path.split("/").pop()} (${view.name.split(".").pop()})`;
      object.data.text = shown(rendition);
      object.data.name =
        NAMES[rendition.mime] ?? (rendition.mime.endsWith("json") ? "view.json" : "view.txt");
    },
    // its file's URI: a write to the file reloads the rendition
    watches: (object, uri) => object.params.source === uri,
    components: (object) => [
      column("root", ["head", "body"]),
      ...editorHead(bind("/title")),
      { id: "body", component: CODE_EDITOR, text: bind("/text"), uri: object.params.uri },
    ],
  }),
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
      object.data.labels = {
        body: t("editor.body", "Text"),
        save: t("editor.save", "Save"),
        conflict: t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: t("editor.keepMine", "Keep mine"),
        takeTheirs: t("editor.takeTheirs", "Take theirs"),
      };
      const resource = workspace.resource(object.params.uri);
      object.data.uri = resource.uri;
      object.data.title = `${resource.path} (${resource.mime})`;
      object.data.status ??= "";
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    watches: watchesOwn,
    autosave: "save",
    components: (object) => [
      column("root", ["head", "conflict", "body", "actions", "status"]),
      ...editorHead(bind("/title")),
      ...editorConflict(),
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
