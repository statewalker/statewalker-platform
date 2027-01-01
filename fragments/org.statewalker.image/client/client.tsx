// The image fragment's client half (statewalker/statewalker-root#907): `ImageViewer`, one
// component of webrun-views-react's tree. The viewer's data model names the image by its `uri`
// (never its bytes: ADR surface-data-and-editor-races, decision 2); the page reads the bytes
// through the runtime's content route, as its member, and shows them from a blob URL, as
// org.statewalker.pdf does. Its texts are the view's `labels`, translated by the runtime.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState } from "react";
import { IMAGE_VIEWER, type ImageTool } from "../src/api.js";
import { type Box, Boxes } from "./boxes.js";

interface Model {
  uri?: string;
  mime?: string;
  /** The bytes' revision: a new one is read again. */
  rev?: string;
  title?: string;
  labels?: Record<string, string>;
  /** What other fragments do with parts of the image. */
  tools?: ImageTool[];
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
  const { url } = state;
  return (
    <Shown
      // the boxes are on this image, and no other
      key={url}
      url={url}
      name={m.title ?? ""}
      t={t}
      tools={m.tools ?? []}
      onMarked={(context) => client.run(surfaceId, { name: "marked", context })}
    />
  );
}

interface ShownProps {
  url: string;
  name: string;
  t: (key: string, english: string) => string;
  tools: ImageTool[];
  onMarked(what: Record<string, unknown>): Promise<unknown>;
}
/** The image, and the boxes a person draws on it for a tool. */
function Shown({ url, name, t, tools, onMarked }: ShownProps) {
  const image = useRef<HTMLImageElement>(null);
  const [marking, setMarking] = useState(false);
  const [areas, setAreas] = useState<Box[]>([]);
  const mark = t("viewer.mark", "Mark areas");
  return (
    <>
      {tools.length ? (
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={marking ? "secondary" : "outline"}
            aria-pressed={marking}
            onClick={() => setMarking(!marking)}
          >
            {mark}
          </Button>
          {marking && !areas.length ? (
            <span className="text-muted-foreground text-xs">
              {t("viewer.markHint", "Draw boxes on the picture. A click removes one.")}
            </span>
          ) : null}
          {marking && areas.length ? (
            <>
              {tools
                .filter(({ one }) => !one || areas.length === 1)
                .map(({ command, label }, i) => (
                  <Button
                    key={command}
                    size="sm"
                    variant={i ? "outline" : "default"}
                    onClick={() => void onMarked({ command, areas })}
                  >
                    {`${label} (${areas.length})`}
                  </Button>
                ))}
              <Button size="sm" variant="ghost" onClick={() => setAreas([])}>
                {t("viewer.clear", "Clear")}
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {/* its own size, at most the view's width (a column stretches its children; the box does not) */}
      <div className="flex">
        <div className="relative">
          <img ref={image} src={url} alt={name} className="h-auto max-w-full rounded-md" />
          {marking ? (
            <Boxes
              areas={areas}
              wide={image.current?.naturalWidth || 1}
              high={image.current?.naturalHeight || 1}
              onChange={setAreas}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(IMAGE_VIEWER, ImageViewer);
}

export function start(context: ClientContext): void {
  page = context;
}
