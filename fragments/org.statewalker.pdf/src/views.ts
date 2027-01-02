// The "editor" view for PDFs: a surface whose main component the client half draws
// (client/client.tsx). The file is named by its `uri`, never its bytes: the page reads them through
// the content route, and again when `rev` changes. The viewer's texts come translated in `labels`.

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
import { ID, PageTools, PDF_VIEWER } from "./api.js";
import { LABELS } from "./labels.js";

const Viewer = declare(ID).adapter<View<ViewRef>>("viewer");
const VIEWER = Viewer.id;

/** A short revision of the bytes (FNV-1a and the length): what changes when the file does. */
function revisionOf(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
  return `${(h >>> 0).toString(16)}-${bytes.length}`;
}

export const views = () => [
  provide(Viewer, {
    level: "resource",
    mime: ["application/pdf"],
    extensions: [".pdf"],
    title: "PDF Viewer",
    view: Editor,
    create: (resource) => ({ open: async () => editorRef(VIEWER, resource.uri) }),
  }),
  viewType({
    type: VIEWER,
    data: ["title", "uri", "rev", "labels", "tools"],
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
      const { registry } = ctx.workspace;
      if (registry.has(PageTools.id))
        object.data.tools = await ctx.workspace.require(PageTools).tools();
    },
    // the command itself checks what its caller may do
    readerActions: ["drawn"],
    actions: {
      /** What was drawn on the pages is given to the command that was chosen for it. */
      async drawn({ object, input: { command, areas, strokes }, ctx }) {
        const tools = await ctx.workspace.require(PageTools).tools();
        // the page names one of the commands it was given, and no other
        if (!tools.some(({ runs }) => runs.some((run) => run.command === command))) return;
        const args = {
          file: object.params.uri,
          ...(areas ? { areas } : { strokes }),
          choose: true,
        };
        await ctx.runtime.run({ id: command } as never, args as never);
      },
    },
    watches: watchesOwn,
    components: () => [
      column("root", ["head", "viewer"]),
      ...editorHead(bind("/title")),
      { id: "viewer", component: PDF_VIEWER },
    ],
  }),
];
