// Two views of a note: "html" (an article, themed by the fragment's setting) and "editor" (an
// A2UI surface: the client half's MarkdownEditor, CodeMirror beside a live preview; Save; the
// outline). Source of the editor: statewalker-platform apps/files/fragments/markdown (a CodeMirror
// editor and its preview, contributed to the files fragment's `editors` point).

import {
  Access,
  declare,
  provide,
  type Rendition,
  Settings,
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
import { outline } from "./adapters.js";
import { Html, ID as MARKDOWN, MARKDOWN_EDITOR, RecentNotes } from "./api.js";
import { createRenderer } from "./render.js";

const own = declare(MARKDOWN);
const HtmlView = own.adapter<View<Rendition>>("html");
const EditorView = own.adapter<View<ViewRef>>("editor");
const EDITOR = EditorView.id;

/** A note as HTML: CommonMark and GFM (headings, lists, code, quotes, tables) by the preview's own
 * renderer, raw HTML shown as text and only safe link targets kept (statewalker-platform#358). */
const toHtml = (md: string, uri: string) => createRenderer(uri)(md);

export const views = () => [
  provide(HtmlView, {
    level: "resource",
    mime: ["text/markdown"],
    view: Html,
    create: (resource) => ({
      open: async () => {
        // the fragment's setting, through the mount's scope chain (project > … > its default)
        const theme = await resource.mount.require(Settings).get(own.key("theme"));
        const html = await resource.memo(own.key("html"), async () =>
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
    async load(object, ctx) {
      object.data.labels = {
        save: await ctx.t("editor.save", "Save"),
        outline: await ctx.t("editor.outline", "Outline"),
        edit: await ctx.t("editor.edit", "Edit"),
        split: await ctx.t("editor.split", "Split"),
        preview: await ctx.t("editor.preview", "Preview"),
        conflict: await ctx.t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: await ctx.t("editor.keepMine", "Keep mine"),
        takeTheirs: await ctx.t("editor.takeTheirs", "Take theirs"),
      };
      const resource = ctx.workspace.resource(object.params.uri);
      if (!object.data.uri) await ctx.get(RecentNotes).opened(resource.uri);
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
      async save({ object, ctx }) {
        ctx.get(Access).assert(object.params.uri, "write", ctx);
        const resource = ctx.workspace.resource(object.params.uri);
        await resource.require(FileContent).write(object.fields.text);
        object.data.outline = await outline(resource);
        object.data.status = await ctx.t("editor.saved", "Saved {uri}", { uri: resource.uri });
      },
    },
  }),
];
