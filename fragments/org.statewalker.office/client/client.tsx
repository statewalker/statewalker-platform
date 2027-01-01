// The office fragment's client half: one component per viewer. Each is a module of its own, with
// its engine (megabytes of WebAssembly), loaded the first time such a file is opened.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type ComponentType, lazy, Suspense } from "react";
import {
  DOCUMENT_VIEWER,
  DOCX_EDITOR,
  PPTX_EDITOR,
  SHEET_VIEWER,
  SLIDES_VIEWER,
} from "../src/api.js";
import { setPage } from "./frame.js";

const onOpen = (load: () => Promise<{ default: ComponentType<ComponentProps> }>) => {
  const Viewer = lazy(load);
  return (props: ComponentProps) => (
    <Suspense fallback={null}>
      <Viewer {...props} />
    </Suspense>
  );
};

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(
    DOCUMENT_VIEWER,
    onOpen(() => import("./document.js")),
  );
  renderer.component?.(
    DOCX_EDITOR,
    onOpen(() => import("./docx.js")),
  );
  renderer.component?.(
    SHEET_VIEWER,
    onOpen(() => import("./sheet.js")),
  );
  renderer.component?.(
    SLIDES_VIEWER,
    onOpen(() => import("./slides.js")),
  );
  renderer.component?.(
    PPTX_EDITOR,
    onOpen(() => import("./pptx.js")),
  );
}

export function start(context: ClientContext): void {
  setPage(context);
  // nothing waits for it, and a browser that keeps nothing has nothing to forget
  void import("./draft-store.js").then(({ draftStore }) => draftStore.tidy()).catch(() => {});
}
