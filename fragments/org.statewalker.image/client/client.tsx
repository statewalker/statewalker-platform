// The image fragment's client half (statewalker/statewalker-root#907): `ImageViewer`, one
// component of webrun-views-react's tree. The viewer's data model names the image by its `uri`
// (never its bytes: ADR surface-data-and-editor-races, decision 2); the page reads the bytes
// through the runtime's content route, as its member, and shows them from a blob URL, as
// org.statewalker.pdf does. Its texts are the view's `labels`, translated by the runtime.

import type { ClientContext, ClientRenderer } from "@statewalker/core.kernel/client";
import { Alert, AlertDescription } from "@statewalker/core.ui.view-shadcn";
import { useModel } from "@statewalker/core.workbench.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { IMAGE_VIEWER } from "../src/api.js";

interface Model {
  uri?: string;
  mime?: string;
  /** The bytes' revision: a new one is read again. */
  rev?: string;
  title?: string;
  labels?: Record<string, string>;
}

/** The page's context (its content route, as its member), once the page shows its runtime. */
let page: ClientContext | undefined;

type State =
  | { status: "none" }
  | { status: "loading" }
  | { status: "shown"; url: string }
  | { status: "failed" };

export function ImageViewer({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const t = (key: string, english: string) => m.labels?.[key] ?? english;
  const { uri, mime, rev } = m;
  const [state, setState] = useState<State>({ status: uri ? "loading" : "none" });

  useEffect(() => {
    // a stand-in (not an image a browser draws) has no uri: nothing to show
    if (!uri) return setState({ status: "none" });
    let live = true;
    let url: string | undefined;
    setState({ status: "loading" });
    (page ? page.content.read(uri) : Promise.resolve(undefined))
      .then((bytes) => {
        if (!live) return;
        if (!bytes?.length) return setState({ status: "failed" });
        url = URL.createObjectURL(new Blob([bytes.slice()], { type: mime ?? "" }));
        setState({ status: "shown", url });
      })
      .catch(() => live && setState({ status: "failed" }));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [uri, mime, rev]);

  if (state.status === "none") return null;
  if (state.status === "failed") {
    return (
      <Alert variant="destructive">
        <AlertDescription>{t("viewer.failed", "The image could not be read.")}</AlertDescription>
      </Alert>
    );
  }
  if (state.status === "loading") {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("viewer.loading", "Loading the image…")}
      </p>
    );
  }
  return (
    // its own size, at most the view's width (a column stretches its children; the box does not)
    <div className="flex">
      <img src={state.url} alt={m.title ?? ""} className="h-auto max-w-full rounded-md" />
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(IMAGE_VIEWER, ImageViewer);
}

export function start(context: ClientContext): void {
  page = context;
}
