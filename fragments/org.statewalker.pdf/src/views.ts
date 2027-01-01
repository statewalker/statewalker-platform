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
import { AreaTool, ID, PDF_VIEWER } from "./api.js";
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
    data: ["title", "uri", "rev", "labels", "areas"],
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
      if (registry.has(AreaTool.id))
        object.data.areas = await ctx.workspace.require(AreaTool).labels();
    },
    // the command itself checks what its caller may do
    readerActions: ["areas"],
    actions: {
      /** What was marked on the pages is given to the fragment that works on areas. */
      async areas({ object, input, ctx }) {
        const { command } = ctx.workspace.require(AreaTool);
        const args = { file: object.params.uri, areas: input.areas, choose: true };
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
