// The "editor" view for PDFs: an A2UI surface whose main component is `PdfViewer`, a component
// the basic catalog lacks; the page gets it from this fragment's client half (client.ts).

import { adapterToken, provide, type View, viewType } from "@statewalker/core.kernel";
import {
  bind,
  type Component,
  column,
  Editor,
  editorHead,
  editorRef,
} from "@statewalker/core.kernel/a2ui";
import type { ViewRef } from "@statewalker/core.kernel/views";
import { ID, PDF_VIEWER, type PdfViewerProps } from "./api.js";

const VIEWER = `${ID}/viewer`;
const Viewer = adapterToken<View<ViewRef>>(VIEWER);

const pdfViewer = (id: string, props: PdfViewerProps): Component => ({
  id,
  component: PDF_VIEWER,
  ...props,
});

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
    data: ["title"],
    async load(object, { workspace }) {
      object.data.title = workspace.resource(object.params.uri).path;
    },
    components: (object) => [
      column("root", ["head", "viewer"]),
      ...editorHead(bind("/title")),
      pdfViewer("viewer", { uri: object.params.uri, name: object.data.title }),
    ],
  }),
];
