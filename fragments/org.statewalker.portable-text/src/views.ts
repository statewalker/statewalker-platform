// The rich-text editor of Markdown files: an "editor" view for text/markdown at priority 5
// (before the Markdown editor and the text editor; the setting "Markdown editor" or Open With
// picks another), and its view object, the same shape as the Markdown editor's: the Markdown is a
// draft field every connection shares, a pause in typing (or Save, in the File menu) writes it, a
// write from anywhere reloads it.

import {
  Access,
  declare,
  nameOf,
  provide,
  Settings,
  type View,
  viewType,
} from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorConflict,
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
import { textEditorRef } from "@statewalker/system.files/editor-text";
import { slotsIn } from "@statewalker/system.files/embedded-calls";
import {
  LINKS_FROM_TOP,
  PAGE_SLOT,
  ID as PORTABLE_TEXT,
  RICH_TEXT_EDITOR,
  RUN_CELLS,
} from "./api.js";
import { pageTexts } from "./texts.js";

const RichText = declare(PORTABLE_TEXT).adapter<View<ViewRef>>("editor");
export const EDITOR = RichText.id;
/** org.statewalker.markdown's editor of the same files. */
const MARKDOWN_EDITOR = "org.statewalker.markdown/editor";

/** The place of the page a build makes of the note, where there is one. */
const pageSlot = (options: unknown): Record<string, ViewSlot> => {
  const call = (options as { page?: ViewSlot["call"] } | undefined)?.page;
  return call ? { [PAGE_SLOT]: { call } } : {};
};

export const views = () => [
  provide(RichText, {
    level: "resource",
    mime: ["text/markdown"],
    extensions: [".md", ".markdown"],
    title: "Rich Text",
    view: Editor,
    priority: 5,
    create: (resource) => ({ open: () => textEditorRef(EDITOR, resource) }),
  }),
  viewType({
    type: EDITOR,
    fields: ["text"],
    texts: ["text"],
    data: ["title", "editor", "status", "labels", "options", "locked"],
    async load(object, ctx) {
      object.data.labels = {
        placeholder: await ctx.t("editor.placeholder", "Start writing, or type / to insert"),
        conflict: await ctx.t(
          "editor.conflict",
          "This file changed elsewhere while you were typing. Keep your version, or take theirs?",
        ),
        keepMine: await ctx.t("editor.keepMine", "Keep mine"),
        texts: await pageTexts(ctx),
        takeTheirs: await ctx.t("editor.takeTheirs", "Take theirs"),
      };
      const resource = ctx.workspace.resource(object.params.uri);
      object.data.title = resource.path;
      object.data.editor = await ctx.t("editor.name", "Rich Text");
      object.data.status ??= "";
      object.data.locked = resource.mount.require(ProjectFiles).readOnly;
      // a client half's component is given texts and numbers only; bound to a datum itself, not to
      // a part of one, it would be read-only
      const page = ctx.workspace.registry.has(BuiltPage.id)
        ? await ctx.workspace.require(BuiltPage).callOf(resource.uri)
        : undefined;
      object.data.options = {
        ...(page && { page }),
        shows: page ? "yes" : "",
        first:
          (await ctx.workspace.require(Settings).get(MARKDOWN_EDITOR_SETTING)) === EDITOR
            ? "yes"
            : "",
        fromTop: (await ctx.setting<boolean>(LINKS_FROM_TOP)) ? "yes" : "",
        source: ctx.workspace.registry.has(MARKDOWN_EDITOR) ? MARKDOWN_EDITOR : "",
        cells: (await ctx.setting<boolean>(RUN_CELLS)) ? "" : "ask",
      };
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    watches: watchesOwn,
    autosave: "save",
    // its `view` blocks and the files it shows (a note in it is drawn by the page)
    slots: ({ data, fields, params }) => ({
      ...slotsIn(String(fields.text ?? ""), params.uri),
      ...pageSlot(data.options),
      [BELOW_FILE]: { many: true },
    }),
    components: (object) => [
      // its tab has the file's name and its Close
      column("root", ["conflict", "body", "status", "below"]),
      ...editorConflict(),
      {
        id: "body",
        component: RICH_TEXT_EDITOR,
        text: bind("/text"),
        uri: object.params.uri,
        placeholder: bind("/labels/placeholder"),
        fromTop: bind("/options/fromTop"),
        cells: bind("/options/cells"),
        source: bind("/options/source"),
        first: bind("/options/first"),
        page: bind("/options/shows"),
        texts: bind("/labels/texts"),
      },
      text("status", bind("/status"), "caption"),
      slot("below", BELOW_FILE),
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
