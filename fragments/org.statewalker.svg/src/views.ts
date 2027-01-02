// The editor of SVG files: an "editor" view for image/svg+xml, before the text editor, which stays
// under Open With. A file that the drawing fragment's editor can show exactly opens there. The file's text is a draft field every connection shares, as a Markdown file's
// is: a pause in the changes writes it, and a write from anywhere reloads it.

import { Access, declare, nameOf, provide, type View, viewType } from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorConflict,
  editorRef,
  text,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { Drawings, EDITOR as SHARED_EDITOR } from "@statewalker/fragment.drawing/api";
import { FileContent, ProjectFiles } from "@statewalker/system.files/api";
import { textEditorRef } from "@statewalker/system.files/editor-text";
import { DRAWING_EDITOR, ID } from "./api.js";
import { LABELS, type Label } from "./labels.js";
import { isExact } from "./objects.js";

const Drawing = declare(ID).adapter<View<ViewRef>>("editor");
export const EDITOR = Drawing.id;

export const views = () => [
  provide(Drawing, {
    level: "resource",
    mime: ["image/svg+xml"],
    extensions: [".svg"],
    title: "Drawing",
    view: Editor,
    priority: 5,
    create: (resource) => ({
      async open() {
        const { workspace, uri } = resource;
        // the drawing editor, with its tools and several hands at once, where it shows all of the file
        if (workspace.registry.match(workspace, Drawings.id).length) {
          const text = (await resource.require(FileContent).text()) ?? "";
          if (isExact(text)) return editorRef(SHARED_EDITOR, uri);
        }
        return textEditorRef(EDITOR, resource);
      },
    }),
  }),
  viewType({
    type: EDITOR,
    icon: "shapes",
    fields: ["text"],
    texts: ["text"],
    data: ["title", "editor", "status", "labels", "options", "locked"],
    async load(object, ctx) {
      object.data.labels = {
        conflict: await ctx.t(
          "editor.conflict",
          "This file changed elsewhere while you were drawing. Keep your version, or take theirs?",
        ),
        keepMine: await ctx.t("editor.keepMine", "Keep mine"),
        takeTheirs: await ctx.t("editor.takeTheirs", "Take theirs"),
      };
      const resource = ctx.workspace.resource(object.params.uri);
      const locked = resource.mount.require(ProjectFiles).readOnly;
      const texts = await Promise.all(
        (Object.keys(LABELS) as Label[]).map(async (key) => [
          key,
          await ctx.t(`drawing.${key}`, LABELS[key]),
        ]),
      );
      object.data.title = resource.path;
      object.data.editor = await ctx.t("editor.name", "Drawing");
      object.data.status ??= "";
      object.data.locked = locked;
      // a client half's component is given texts and numbers only
      object.data.options = {
        locked: locked ? "yes" : "",
        texts: JSON.stringify(Object.fromEntries(texts)),
      };
      object.fields.text = (await resource.require(FileContent).text()) ?? "";
    },
    watches: watchesOwn,
    autosave: "save",
    components: (object) => [
      column("root", ["conflict", "body", "status"]),
      ...editorConflict(),
      {
        id: "body",
        component: DRAWING_EDITOR,
        text: bind("/text"),
        uri: object.params.uri,
        locked: bind("/options/locked"),
        labels: bind("/options/texts"),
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
