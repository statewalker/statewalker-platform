// The client half of the image viewer: one tab per image (the `viewer` view, opened by
// org.statewalker.files for image/* through the `editors` point), read through
// org.statewalker.files' `read` as base64 and shown from a blob: URL in an <img> (an SVG's scripts
// never run there), on a checkerboard. Zoom: fit (the default), actual size, the presets in
// between, ctrl+wheel; a click on the image toggles fit and actual size. React, shadcn and the
// client API come from the shell's import map.
import { commands } from "@statewalker/client.core";
import { Button } from "@statewalker/ui.view.shadcn";
import { Maximize, Minimize, ZoomIn, ZoomOut } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  formatBytes,
  formatZoom,
  type Size,
  scaleOf,
  stepZoom,
  wheelZoom,
  type Zoom,
} from "./zoom.js";

const READ = "org.statewalker.files/read";
const STAT = "org.statewalker.files/stat";
const LIST_VIEWS = "system.workbench/list-views";

/** The parts of system.workbench's `ViewPanel` the viewer uses. */
interface ViewPanel {
  readonly id: string;
  readonly instance?: string;
  readonly input?: unknown;
  setContext(keys: Record<string, string | number | boolean | undefined>): void;
  isActive(): boolean;
  onDidChangeActive(listener: (active: boolean) => void): () => void;
}

/** What one open viewer offers the zoom commands. */
interface ViewerControl {
  readonly panel: ViewPanel;
  setZoom(zoom: Zoom | ((scale: number) => Zoom)): void;
}

const viewers = new Map<string, ViewerControl>();

async function activeViewer(id?: string): Promise<ViewerControl | undefined> {
  if (id) return viewers.get(id);
  for (const viewer of viewers.values()) if (viewer.panel.isActive()) return viewer;
  try {
    const { active } = await commands.call<{ active?: string }>(LIST_VIEWS, {});
    return active ? viewers.get(active) : undefined;
  } catch {
    return undefined;
  }
}

const zoomCommand =
  (change: Zoom | ((scale: number) => Zoom)) =>
  async (input?: { id?: string }): Promise<{ zoomed: boolean }> => {
    const viewer = await activeViewer(input?.id);
    viewer?.setZoom(change);
    return { zoomed: viewer !== undefined };
  };

export const zoomIn = zoomCommand((scale) => stepZoom(scale, 1));
export const zoomOut = zoomCommand((scale) => stepZoom(scale, -1));
export const zoomFit = zoomCommand("fit");
export const zoomActual = zoomCommand(1);

function uriOf(panel: ViewPanel): string | undefined {
  const input = panel.input as { uri?: unknown } | undefined;
  return typeof input?.uri === "string" ? input.uri : panel.instance;
}

const basename = (uri: string) => {
  const name = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};

/** Padding kept around a fitted image, in CSS pixels. */
const PADDING = 32;

interface Loaded {
  readonly url: string;
  readonly bytes: number;
  readonly mtime: number;
}

export function ImageViewerView({ panel }: { readonly panel: ViewPanel }) {
  const uri = uriOf(panel);
  const canvas = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<Loaded>();
  const [error, setError] = useState<string>();
  const [natural, setNatural] = useState<Size>({ width: 0, height: 0 });
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const [zoom, setZoomState] = useState<Zoom>("fit");
  const [reload, setReload] = useState(0);

  const scale = scaleOf(zoom, natural, box);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  const setZoom = useCallback((next: Zoom | ((scale: number) => Zoom)) => {
    setZoomState(typeof next === "function" ? next(scaleRef.current) : next);
  }, []);

  // The zoom commands find this viewer by its panel.
  useEffect(() => {
    const control: ViewerControl = { panel, setZoom };
    viewers.set(panel.id, control);
    return () => {
      if (viewers.get(panel.id) === control) viewers.delete(panel.id);
    };
  }, [panel, setZoom]);

  // Read the file; again when the tab comes back and the file changed meanwhile.
  useEffect(() => {
    if (!uri) {
      setError("No image to show.");
      return;
    }
    let current = true;
    let url: string | undefined;
    commands
      .call<{ base64?: string; mimeType: string; size: number; mtime: number }>(READ, {
        uri,
        encoding: "base64",
      })
      .then((read) => {
        if (!current) return;
        const binary = atob(read.base64 ?? "");
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        url = URL.createObjectURL(new Blob([bytes], { type: read.mimeType }));
        setError(undefined);
        setImage({ url, bytes: bytes.length, mtime: read.mtime });
      })
      .catch((e) => {
        if (!current) return;
        setImage(undefined);
        setError(`${basename(uri)} cannot be read: ${e instanceof Error ? e.message : String(e)}`);
      });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [uri, reload]);

  const mtime = image?.mtime;
  useEffect(
    () =>
      panel.onDidChangeActive((active) => {
        if (!active || !uri) return;
        commands
          .call<{ mtime?: number }>(STAT, { uri })
          .then((stat) => {
            if (stat.mtime !== undefined && stat.mtime !== mtime) setReload((n) => n + 1);
          })
          .catch(() => setReload((n) => n + 1));
      }),
    [panel, uri, mtime],
  );

  // The fitted scale follows the panel's size.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setBox({
        width: element.clientWidth - PADDING * 2,
        height: element.clientHeight - PADDING * 2,
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The status bar reads these.
  const dimensions = natural.width ? `${natural.width} × ${natural.height}` : undefined;
  const zoomText = natural.width
    ? `${formatZoom(scale)}${zoom === "fit" ? " (fit)" : ""}`
    : undefined;
  useEffect(() => {
    panel.setContext({
      dimensions,
      zoom: zoomText,
      imageSize: image ? formatBytes(image.bytes) : undefined,
    });
  }, [panel, dimensions, zoomText, image]);

  // Ctrl+wheel (and a trackpad's pinch) zooms; a passive React listener could not keep the page's
  // own zoom from happening too.
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(wheelZoom(scaleRef.current, event.deltaY));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [setZoom]);

  const width = Math.max(1, Math.round(natural.width * scale));
  const height = Math.max(1, Math.round(natural.height * scale));

  return (
    <div
      className="sw-image-viewer relative flex h-full min-h-0 flex-col bg-background"
      data-testid="image-viewer"
    >
      <div className="absolute top-2 right-3 z-10 flex items-center gap-0.5 rounded-md border border-border bg-background/90 p-0.5 shadow-sm backdrop-blur">
        <ToolButton title="Zoom Out (Ctrl+-)" onClick={() => setZoom((s) => stepZoom(s, -1))}>
          <ZoomOut className="size-4" />
        </ToolButton>
        <span className="min-w-12 text-center text-muted-foreground text-xs tabular-nums">
          {natural.width ? formatZoom(scale) : "–"}
        </span>
        <ToolButton title="Zoom In (Ctrl+=)" onClick={() => setZoom((s) => stepZoom(s, 1))}>
          <ZoomIn className="size-4" />
        </ToolButton>
        <ToolButton title="Fit (Ctrl+0)" active={zoom === "fit"} onClick={() => setZoom("fit")}>
          <Minimize className="size-4" />
        </ToolButton>
        <ToolButton title="Actual Size (Ctrl+1)" active={zoom === 1} onClick={() => setZoom(1)}>
          <Maximize className="size-4" />
        </ToolButton>
      </div>
      <div
        ref={canvas}
        className="grid min-h-0 flex-1 place-items-center overflow-auto"
        style={{ padding: PADDING }}
      >
        {error ? (
          <div className="text-muted-foreground text-sm">
            {error}{" "}
            <Button variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
              Reload
            </Button>
          </div>
        ) : image ? (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the zoom keys (Ctrl+0, Ctrl+1) do the same.
          <img
            src={image.url}
            alt={uri ? basename(uri) : ""}
            draggable={false}
            title={zoom === "fit" ? "Click for actual size" : "Click to fit"}
            onLoad={(event) =>
              setNatural({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight,
              })
            }
            onClick={() => setZoom(zoom === "fit" ? 1 : "fit")}
            className={`sw-checkerboard max-w-none shadow-sm ring-1 ring-border ${
              zoom === "fit" ? "cursor-zoom-in" : "cursor-zoom-out"
            }`}
            style={{
              width: natural.width ? width : undefined,
              height: natural.width ? height : undefined,
              imageRendering: scale >= 3 ? "pixelated" : undefined,
            }}
          />
        ) : (
          <div className="text-muted-foreground text-sm">Loading…</div>
        )}
      </div>
      <div className="flex-none border-border border-t px-3 py-0.5 text-muted-foreground text-xs tabular-nums">
        {natural.width && image ? `${dimensions} · ${zoomText} · ${formatBytes(image.bytes)}` : " "}
      </div>
    </div>
  );
}

function ToolButton({
  title,
  active,
  onClick,
  children,
}: {
  readonly title: string;
  readonly active?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      title={title}
      aria-label={title}
      aria-pressed={active}
      onClick={onClick}
      className={`size-7 ${active ? "bg-accent text-accent-foreground" : ""}`}
    >
      {children}
    </Button>
  );
}
