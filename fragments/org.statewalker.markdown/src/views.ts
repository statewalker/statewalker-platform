// Two views of a note: "html" (an article, themed by the fragment's setting) and "editor" (an
// A2UI surface: the client half's MarkdownEditor, CodeMirror beside a live preview; Save; the
// outline). Source of the editor: statewalker-platform apps/files/fragments/markdown (a CodeMirror
// editor and its preview, contributed to the files fragment's `editors` point).

import {
  Access,
  declare,
  nameOf,
  provide,
  type Rendition,
  Settings,
  type View,
  viewType,
} from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorConflict,
  editorHead,
  fileRef,
  Inline,
  slot,
  text,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef, ViewSlot } from "@statewalker/core.sdk/views";
import {
  BELOW_FILE,
  BuiltPage,
  FileContent,
  MARKDOWN_EDITOR_SETTING,
  ProjectFiles,
} from "@statewalker/system.files/api";
import { baseMayMove, newBase } from "@statewalker/system.files/baseline";
import { textEditorRef } from "@statewalker/system.files/editor-text";
import { slotsIn } from "@statewalker/system.files/embedded-calls";
import {
  Html,
  ID as MARKDOWN,
  MARKDOWN_EDITOR,
  MARKDOWN_NOTE,
  PAGE_SLOT,
  RecentNotes,
} from "./api.js";
import { createRenderer, sectionOf } from "./render.js";

const own = declare(MARKDOWN);
const HtmlView = own.adapter<View<Rendition>>("html");
/** org.statewalker.portable-text's setting; unknown, and so not on, without that fragment. */
const RUN_CELLS = "org.statewalker.portable-text/run-cells";
/** Its editor of the same files. */
const RICH_TEXT = "org.statewalker.portable-text/editor";
const EditorView = own.adapter<View<ViewRef>>("editor");
const NoteView = own.adapter<View<ViewRef>>("note");
export const EDITOR = EditorView.id;
const NOTE = NoteView.id;

/** A note as HTML: CommonMark and GFM (headings, lists, code, quotes, tables) by the preview's own
 * renderer, raw HTML shown as text and only safe link targets kept (statewalker-platform#358). */
const toHtml = (md: string, uri: string) => createRenderer(uri)(md);

/** The place of the page a build makes of the note, where there is one. */
const pageSlot = (options: unknown): Record<string, ViewSlot> => {
  const call = (options as { page?: ViewSlot["call"] } | undefined)?.page;
  return call ? { [PAGE_SLOT]: { call } } : {};
};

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
    create: (resource) => ({ open: () => textEditorRef(EDITOR, resource) }),
  }),
  provide(NoteView, {
    level: "resource",
    mime: ["text/markdown"],
    extensions: [".md", ".markdown"],
    view: Inline,
    create: (resource) => ({ open: async () => fileRef(NOTE, resource.uri) }),
  }),
  // The note as it reads inside another view, or its section: what it shows itself is in its slots
  viewType({
    type: NOTE,
    data: ["title", "text"],
    async load({ data, params }, { workspace, ...ctx }) {
      const { uri, section } = params;
      const resource = workspace.resource(uri);
      const text = (await resource.require(FileContent).text()) ?? "";
      const part = section ? sectionOf(text, section) : text;
      const name =
        resource.path
          .split("/")
          .pop()
          ?.replace(/\.(md|markdown)$/i, "") ?? "";
      const missing = part === undefined;
      data.title = missing
        ? await ctx.t("note.no-section", "{name} has no section “{section}”", { name, section })
        : name;
      data.text = part ?? "";
    },
    watches: watchesOwn,
    slots: ({ data, params }) => slotsIn(String(data.text ?? ""), params.uri),
    components: ({ params }) => [
      {
        id: "root",
        component: MARKDOWN_NOTE,
        title: bind("/title"),
        text: bind("/text"),
        uri: params.uri,
      },
    ],
  }),
  // The editor, a view object per note: the text is a shared field, Save (or a pause in typing) writes it, and any write
  // of the note (from this editor, another connection or a command) reloads its text.
  viewType({
    type: EDITOR,
    fields: ["text"],
    texts: ["text"],
    data: ["uri", "title", "status", "labels", "options", "locked"],
    async load(object, ctx) {
      object.data.labels = {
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
      const { registry } = ctx.workspace;
      const page = registry.has(BuiltPage.id)
        ? await ctx.workspace.require(BuiltPage).callOf(resource.uri)
        : undefined;
      object.data.options = {
        ...(page && { page }),
        shows: page ? "yes" : "",
        rich: registry.has(RICH_TEXT) ? RICH_TEXT : "",
        first:
          (await ctx.workspace.require(Settings).get(MARKDOWN_EDITOR_SETTING)) === EDITOR
            ? "yes"
            : "",
        base: newBase(),
        // the rich-text editor's setting: whether a note's cells run as it opens
        cells: (await ctx.setting(RUN_CELLS)) === true ? "run" : "ask",
      };
      object.data.status ??= "";
      object.data.locked = resource.mount.require(ProjectFiles).readOnly;
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    on: [baseMayMove],
    watches: watchesOwn,
    autosave: "save",
    slots: ({ fields, params, data }) => ({
      ...slotsIn(String(fields.text ?? ""), params.uri),
      ...pageSlot(data.options),
      [BELOW_FILE]: { many: true },
    }),
    components: (object) => [
      column("root", ["head", "conflict", "body", "status", "below"]),
      ...editorHead(bind("/title")),
      ...editorConflict(),
      {
        id: "body",
        component: MARKDOWN_EDITOR,
        text: bind("/text"),
        base: bind("/options/base"),
        uri: object.params.uri,
        editLabel: bind("/labels/edit"),
        splitLabel: bind("/labels/split"),
        previewLabel: bind("/labels/preview"),
        // under `options`: bound to a data field itself, which no page writes, the whole editor
        // would be read-only
        cells: bind("/options/cells"),
        page: bind("/options/shows"),
        rich: bind("/options/rich"),
        first: bind("/options/first"),
      },
      text("status", bind("/status"), "caption"),
      slot("below", BELOW_FILE),
    ],
    actions: {
      async save({ object, ctx }) {
        ctx.get(Access).assert(object.params.uri, "write", ctx);
        const resource = ctx.workspace.resource(object.params.uri);
        await resource.require(FileContent).write(object.fields.text);
        object.data.status = await ctx.t("editor.saved", "Saved {name}", {
          name: nameOf(resource.uri),
        });
      },
    },
  }),
];
