// The "editor" view for PDFs: an A2UI surface whose main component is `PdfViewer`, a component
// the basic catalog lacks; the page gets it from this fragment's client half (client.ts).

import {
  type A2uiMessage,
  type Component,
  column,
  surface,
  text,
} from "../../src/a2ui/messages.ts";
import { Editor } from "../../src/a2ui/views.ts";
import { provide } from "../../src/model/fragment.ts";
import { adapterToken, type View } from "../../src/model/tokens.ts";
import { PDF_VIEWER, type PdfViewerProps } from "./api.ts";

const Viewer = adapterToken<View<A2uiMessage[]>>("pdf/viewer");

const pdfViewer = (id: string, props: PdfViewerProps): Component => ({
  id,
  component: PDF_VIEWER,
  ...props,
});

export const views = () => [
  provide(Viewer, {
    level: "resource",
    mime: ["application/pdf"],
    view: Editor,
    create: (resource) => ({
      open: async () =>
        surface("editor", [
          column("root", ["title", "viewer"]),
          text("title", resource.path, "h3"),
          pdfViewer("viewer", { uri: resource.uri, name: resource.path }),
        ]),
    }),
  }),
];
