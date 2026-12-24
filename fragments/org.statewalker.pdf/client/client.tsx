// The PDF fragment's client half: `PdfViewer`, a module of its own with its engine (PDFium, about
// 5 MB of WebAssembly), loaded the first time a PDF is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { setPage } from "@statewalker/fragment.office/frame";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense } from "react";
import { PDF, PDF_VIEWER } from "../src/api.js";

const Viewer = lazy(() => import("./viewer.js"));

function PdfViewer(props: ComponentProps) {
  return (
    <Suspense fallback={null}>
      <Viewer {...props} />
    </Suspense>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PDF_VIEWER, PdfViewer);
  renderer.thumbnail?.(PDF, async (bytes, options) =>
    (await import("./first-page.js")).firstPage(bytes, options),
  );
}

export function start(context: ClientContext): void {
  setPage(context);
}
