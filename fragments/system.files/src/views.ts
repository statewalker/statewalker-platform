// The editor of last resort: any resource as text (CodeMirror, the client half's CodeEditor, in
// the file's language), below every other editor. A view object
// per resource (core.host): its text is a field every connection shares (what several
// people type at once is merged), Save (or a pause in typing) writes it through `FileContent`, and a write from anywhere reloads it.

import {
  Access,
  adapterToken,
  nameOf,
  provide,
  type Rendition,
  type Resource,
  ResourceView,
  shownPath,
  type View,
  viewType,
} from "@statewalker/core.sdk";
import {
  act,
  bind,
  column,
  Editor,
  editorConflict,
  editorHead,
  editorRef,
  text,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import {
  CODE_EDITOR,
  DOWNLOAD_BUTTON,
  ID as FILES,
  FileContent,
  NO_VIEWER,
  OpenResource,
  ProjectFiles,
  Text,
} from "./api.js";
import { baseMayMove, newBase } from "./baseline.js";
import { textEditorRef, tooLong } from "./editor-text.js";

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

/** A file's name, which opens it: where nothing can show the file to read. */
export const FILE_LINK = `${FILES}/file-link`;

const shown = (r: Rendition) =>
  typeof r.body === "string"
    ? r.body
    : r.body instanceof Uint8Array
      ? `${r.mime}, ${r.body.length} bytes`
      : JSON.stringify(r.body, null, 2);

/** How much of a file tells whether it is text. */
const SNIFFED = 8000;

/** Whether a file is no text: a zero byte near its start, as git tells. */
async function isBinary(resource: Resource): Promise<boolean> {
  const { files, path } = resource.require(FileContent);
  let read = 0;
  try {
    for await (const chunk of files.read(path, { length: SNIFFED })) {
      if (chunk.includes(0)) return true;
      read += chunk.length;
      if (read >= SNIFFED) break;
    }
  } catch {
    // a file that can't be read: its editor says why
  }
  return false;
}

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
  viewType({
    type: FILE_LINK,
    data: ["name"],
    async load(object, { workspace }) {
      object.data.name = workspace.resource(object.params.uri).path.split("/").pop();
    },
    components: () => [...act("root", bind("/name"), "open", {}, "borderless")],
    readerActions: ["open"],
    actions: {
      async open({ object, ctx }) {
        await ctx.runtime.run(OpenResource, { uri: object.params.uri });
      },
    },
  }),
  provide(TextEditor, {
    level: "resource",
    title: "Text Editor",
    view: Editor,
    priority: -10,
    create: (resource) => ({
      open: async () =>
        (await isBinary(resource))
          ? editorRef(NO_VIEWER, resource.uri)
          : textEditorRef(TEXT_EDITOR, resource),
    }),
  }),
  viewType({
    type: NO_VIEWER,
    data: ["title", "message", "hint", "labels"],
    async load(object, ctx) {
      const resource = ctx.workspace.resource(object.params.uri);
      const { path, uri } = resource;
      const name = path.split("/").pop() ?? path;
      const dot = name.lastIndexOf(".");
      object.data.title = shownPath(uri);
      object.data.labels = { download: await ctx.t("noViewer.download", "Download") };
      if (!(await isBinary(resource)) && (await tooLong(resource))) {
        object.data.message = await ctx.t("noViewer.long", "This file is too long to open here");
        object.data.hint = await ctx.t(
          "noViewer.longHint",
          "Download it to open it with a program of your computer.",
        );
        return;
      }
      object.data.message =
        dot > 0
          ? await ctx.t("noViewer.kind", "Nothing here can show {kind} files", {
              kind: name.slice(dot),
            })
          : await ctx.t("noViewer.file", "Nothing here can show this file");
      object.data.hint = await ctx.t(
        "noViewer.hint",
        "It is not text. Download it to open it with a program of your computer.",
      );
    },
    components: (object) => [
      column("root", ["head", "message", "hint", "download"]),
      ...editorHead(bind("/title")),
      text("message", bind("/message"), "h4"),
      text("hint", bind("/hint"), "caption"),
      {
        id: "download",
        component: DOWNLOAD_BUTTON,
        text: bind("/labels/download"),
        uri: object.params.uri,
      },
    ],
  }),
  viewType({
    type: TEXT_EDITOR,
    fields: ["text"],
    texts: ["text"],
    data: ["uri", "title", "status", "labels", "options", "locked"],
    async load(object, ctx) {
      object.data.labels = {
        body: await ctx.t("editor.body", "Text"),
        conflict: await ctx.t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: await ctx.t("editor.keepMine", "Keep mine"),
        takeTheirs: await ctx.t("editor.takeTheirs", "Take theirs"),
      };
      const resource = ctx.workspace.resource(object.params.uri);
      object.data.uri = resource.uri;
      object.data.title = `${resource.path} (${resource.mime})`;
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
        component: CODE_EDITOR,
        text: bind("/text"),
        base: bind("/options/base"),
        uri: object.params.uri,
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
