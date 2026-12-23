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
import { FileContent } from "@statewalker/system.files/api";
import { DOCUMENT_VIEWER, ID, SHEET_VIEWER, SLIDES_VIEWER } from "./api.js";
import { LABELS } from "./labels.js";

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
    extensions: [".pptx", ".ppt", ".odp", ".otp"],
  },
] as const;

/** A short revision of the bytes (FNV-1a and the length): what changes when the file does. */
function revisionOf(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return `${(h >>> 0).toString(16)}-${bytes.length}`;
}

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
      data: ["title", "uri", "rev", "labels"],
      async load(object, ctx) {
        const resource = ctx.workspace.resource(object.params.uri);
        const bytes = (await resource.require(FileContent).bytes()) ?? new Uint8Array();
        object.data.title = resource.path;
        object.data.uri = resource.uri;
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
