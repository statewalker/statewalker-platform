// Two views of a note: "html" (an article, themed by the fragment's setting) and "editor" (an
// A2UI surface: the client half's MarkdownEditor, CodeMirror beside a live preview; Save; the
// outline). Source of the editor: statewalker-platform apps/files/fragments/markdown (a CodeMirror
// editor and its preview, contributed to the files fragment's `editors` point).

import { act, bind, column, divider, list, row, text } from "../../src/a2ui/messages.ts";
import { Editor, editorHead, editorRef, watchesOwn } from "../../src/a2ui/views.ts";
import { provide, viewType } from "../../src/model/fragment.ts";
import { adapterToken, type Rendition, type View } from "../../src/model/tokens.ts";
import type { ViewRef } from "../../src/views/runtime-views.ts";
import { FileContent } from "../system.files/api.ts";
import { L10n } from "../system.l10n/api.ts";
import { outline } from "./adapters.ts";
import { Html, ID as MARKDOWN, MARKDOWN_EDITOR, RecentNotes } from "./api.ts";
import type { Link } from "./server.ts";

const EDITOR = `${MARKDOWN}/editor`;
const HtmlView = adapterToken<View<Rendition>>(`${MARKDOWN}/html`);
const EditorView = adapterToken<View<ViewRef>>(EDITOR);

const toHtml = (md: string) =>
  md
    .split(/\n{2,}/)
    .map((block) => {
      const h = block.match(/^(#{1,6})\s+(.*)$/);
      return h ? `<h${h[1].length}>${h[2]}</h${h[1].length}>` : `<p>${block.trim()}</p>`;
    })
    .join("");

export const views = (f: Link) => [
  provide(HtmlView, {
    level: "resource",
    mime: ["text/markdown"],
    view: Html,
    create: (resource) => ({
      open: async () => {
        const theme = await f.setting(resource.project, "theme");
        const html = await resource.memo(`${MARKDOWN}/html`, async () =>
          toHtml((await resource.require(FileContent).text()) ?? ""),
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
      column("root", ["head", "body", "actions", "status", "divider", "outline.title", "outline"]),
      ...editorHead(bind("/title")),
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
        const resource = scope.workspace.resource(object.params.uri);
        await resource.require(FileContent).write(object.fields.text);
        object.data.outline = await outline(resource);
        const t = await scope.workspace.require(L10n).translator(MARKDOWN);
        object.data.status = t("editor.saved", "Saved {uri}", { uri: resource.uri });
      },
    },
  }),
];
