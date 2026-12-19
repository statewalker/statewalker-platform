// Two views of a note: "html" (an article, themed by the fragment's setting) and "editor" (an
// A2UI surface: the client half's MarkdownEditor, CodeMirror beside a live preview; Save; the
// outline). Source of the editor: statewalker-platform apps/files/fragments/markdown (a CodeMirror
// editor and its preview, contributed to the files fragment's `editors` point).

import {
  Access,
  adapterToken,
  provide,
  type Rendition,
  type View,
  viewType,
} from "@statewalker/core.kernel";
import {
  act,
  bind,
  column,
  divider,
  Editor,
  editorConflict,
  editorHead,
  editorRef,
  list,
  row,
  text,
  watchesOwn,
} from "@statewalker/core.kernel/a2ui";
import type { ViewRef } from "@statewalker/core.kernel/views";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { outline } from "./adapters.js";
import { Html, ID as MARKDOWN, MARKDOWN_EDITOR, RecentNotes } from "./api.js";
import { createRenderer } from "./render.js";
import type { Link } from "./server.js";

const EDITOR = `${MARKDOWN}/editor`;
const HtmlView = adapterToken<View<Rendition>>(`${MARKDOWN}/html`);
const EditorView = adapterToken<View<ViewRef>>(EDITOR);

/** A note as HTML: CommonMark and GFM (headings, lists, code, quotes, tables) by the preview's own
 * renderer, raw HTML shown as text and only safe link targets kept (statewalker-platform#358). */
const toHtml = (md: string, uri: string) => createRenderer(uri)(md);

export const views = (f: Link) => [
  provide(HtmlView, {
    level: "resource",
    mime: ["text/markdown"],
    view: Html,
    create: (resource) => ({
      open: async () => {
        const theme = await f.setting(resource.mount, "theme");
        const html = await resource.memo(`${MARKDOWN}/html`, async () =>
          toHtml((await resource.require(FileContent).text()) ?? "", resource.uri),
        );
        return { mime: "text/html", body: `<article class="theme-${theme}">${html}</article>` };
      },
    }),
  }),
  provide(EditorView, {
    level: "resource",
    mime: ["text/markdown"],
    extensions: [".md", ".markdown"],
    title: "Markdown Editor (source and preview)",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(EDITOR, resource.uri) }),
  }),
  // The editor, a view object per note: the text is a shared field, Save (or a pause in typing) writes it, and any write
  // of the note (from this editor, another connection or a command) reloads text and outline.
  viewType({
    type: EDITOR,
    fields: ["text"],
    data: ["uri", "title", "status", "outline", "labels"],
    async load(object, { workspace }) {
      const t = await workspace.require(L10n).translator(MARKDOWN);
      object.data.labels = {
        save: t("editor.save", "Save"),
        outline: t("editor.outline", "Outline"),
        edit: t("editor.edit", "Edit"),
        split: t("editor.split", "Split"),
        preview: t("editor.preview", "Preview"),
        conflict: t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: t("editor.keepMine", "Keep mine"),
        takeTheirs: t("editor.takeTheirs", "Take theirs"),
      };
      const resource = workspace.resource(object.params.uri);
      if (!object.data.uri) await workspace.require(RecentNotes).opened(resource.uri);
      object.data.uri = resource.uri;
      object.data.title = resource.path;
      object.data.status ??= "";
      object.data.outline = await outline(resource);
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    watches: watchesOwn,
    autosave: "save",
    components: (object) => [
      column("root", [
        "head",
        "conflict",
        "body",
        "actions",
        "status",
        "divider",
        "outline.title",
        "outline",
      ]),
      ...editorHead(bind("/title")),
      ...editorConflict(),
      {
        id: "body",
        component: MARKDOWN_EDITOR,
        text: bind("/text"),
        uri: object.params.uri,
        editLabel: bind("/labels/edit"),
        splitLabel: bind("/labels/split"),
        previewLabel: bind("/labels/preview"),
      },
      row("actions", ["save"]),
      act("save", bind("/labels/save"), "save", {}, "primary"),
      text("status", bind("/status"), "caption"),
      divider("divider"),
      text("outline.title", bind("/labels/outline"), "h4"),
      list("outline", "heading", "/outline"),
      text("heading", bind("label")),
    ],
    actions: {
      async save({ object, scope }) {
        scope.workspace.require(Access).assert(object.params.uri, "write", scope);
        const resource = scope.workspace.resource(object.params.uri);
        await resource.require(FileContent).write(object.fields.text);
        object.data.outline = await outline(resource);
        const t = await scope.workspace.require(L10n).translator(MARKDOWN);
        object.data.status = t("editor.saved", "Saved {uri}", { uri: resource.uri });
      },
    },
  }),
];
