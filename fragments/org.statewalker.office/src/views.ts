// The "editor" views of office files: a surface whose main component the client half draws. The
// file is named by its `uri`, never its bytes: the page reads them through the content route, and
// again when `rev` changes. The viewers' texts come translated in `labels`.

import { declare, provide, type View, viewType } from "@statewalker/core.sdk";
import {
  bind,
  column,
  Editor,
  editorHead,
  editorRef,
  watchesOwn,
} from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { FileContent, ProjectFiles } from "@statewalker/system.files/api";
import {
  DOCUMENT_VIEWER,
  DOCX_EDITOR,
  ID,
  PPTX_EDITOR,
  SHEET_VIEWER,
  SLIDES_VIEWER,
} from "./api.js";
import { LABELS } from "./labels.js";
import { revisionOf } from "./revision.js";

const own = declare(ID);
const OOXML = "application/vnd.openxmlformats-officedocument";

/** What each viewer opens: the formats its engine reads. */
const VIEWERS = [
  {
    view: own.adapter<View<ViewRef>>("document-viewer"),
    title: "Document Viewer",
    component: DOCUMENT_VIEWER,
    mime: [`${OOXML}.wordprocessingml.document`, "application/msword"],
    extensions: [".docx", ".dotx", ".docm", ".dotm", ".doc", ".dot", ".odt", ".ott"],
  },
  // after the one above, which stays what opens a document
  {
    view: own.adapter<View<ViewRef>>("docx-editor"),
    title: "DOCX Editor",
    component: DOCX_EDITOR,
    mime: [`${OOXML}.wordprocessingml.document`],
    extensions: [".docx", ".dotx", ".docm", ".dotm"],
  },
  {
    view: own.adapter<View<ViewRef>>("sheet-viewer"),
    title: "Spreadsheet Viewer",
    component: SHEET_VIEWER,
    mime: [
      `${OOXML}.spreadsheetml.sheet`,
      "application/vnd.ms-excel",
      "text/csv",
      "text/tab-separated-values",
    ],
    extensions: [".xlsx", ".xlsm", ".xls", ".csv", ".tsv"],
  },
  {
    view: own.adapter<View<ViewRef>>("slides-viewer"),
    title: "Presentation Viewer",
    component: SLIDES_VIEWER,
    mime: [`${OOXML}.presentationml.presentation`, "application/vnd.ms-powerpoint"],
    extensions: [".pptx", ".pptm", ".ppsx", ".potx", ".ppt", ".odp", ".otp"],
  },
  {
    view: own.adapter<View<ViewRef>>("pptx-editor"),
    title: "PPTX Editor",
    component: PPTX_EDITOR,
    mime: [`${OOXML}.presentationml.presentation`],
    extensions: [".pptx", ".pptm", ".ppsx", ".potx"],
  },
] as const;

/** The viewers that only show a file. */
const ONLY_SHOW: readonly string[] = [SHEET_VIEWER, SLIDES_VIEWER];
/** What whoever may write it edits in its viewer. */
const EDITED = /\.(docx|docm|dotx|dotm|pptx|pptm|ppsx|potx)$/i;

export const views = () =>
  VIEWERS.flatMap(({ view, title, component, mime, extensions }) => [
    provide(view, {
      level: "resource",
      mime,
      extensions,
      title,
      view: Editor,
      create: (resource) => ({ open: async () => editorRef(view.id, resource.uri) }),
    }),
    viewType({
      type: view.id,
      data: ["title", "uri", "rev", "labels", "reading", "editable", "locked"],
      async load(object, ctx) {
        const resource = ctx.workspace.resource(object.params.uri);
        const bytes = (await resource.require(FileContent).bytes()) ?? new Uint8Array();
        object.data.title = resource.path;
        object.data.uri = resource.uri;
        // shown inside another view (`system.files/show-file`): not edited there
        const locked = resource.mount.require(ProjectFiles).readOnly;
        object.data.locked = locked;
        object.data.reading = object.params.reading ?? (locked ? "yes" : "");
        // the page tells who only reads why nothing can be typed
        object.data.editable =
          !object.data.reading && !ONLY_SHOW.includes(component) && EDITED.test(resource.path);
        object.data.rev = revisionOf(bytes);
        object.data.labels = Object.fromEntries(
          await Promise.all(
            Object.entries(LABELS).map(async ([key, english]) => [key, await ctx.t(key, english)]),
          ),
        );
      },
      watches: watchesOwn,
      components: () => [
        column("root", ["head", "viewer"]),
        ...editorHead(bind("/title")),
        { id: "viewer", component },
      ],
    }),
  ]);
