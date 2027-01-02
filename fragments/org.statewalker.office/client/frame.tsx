// What the three viewers share: the file's bytes read through the page's content route, the page's
// theme, and the frame around an engine (a bar with the page number and the zoom, a strip of
// thumbnails, a message instead of the file).

import {
  type ClientContext,
  type DocumentPages,
  type EditorTool,
  movedOn,
  PAGE_THUMBNAIL,
} from "@statewalker/core.sdk/client";
import { ToolControls, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@statewalker/core.ui.view-shadcn";
import { type FileAction, FileActionsFor } from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { EllipsisIcon } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { LABELS, type LabelKey } from "../src/labels.js";

/** The page's context (its content route, as its member), once the page shows its runtime. */
let page: ClientContext | undefined;
export const setPage = (context: ClientContext) => {
  page = context;
};
export const currentPage = () => page;

export type Translate = (key: LabelKey) => string;

/** A file, read: its bytes in a buffer of their own (an engine may hand it to its worker). */
export interface OfficeFile {
  uri: string;
  name: string;
  bytes: ArrayBuffer;
  /** Only to read, whoever the reader is. */
  readOnly?: boolean;
}
type Reading = { status: "loading" } | { status: "failed" } | { status: "read"; file: OfficeFile };

interface Model {
  uri?: string;
  rev?: string;
  title?: string;
  reading?: string;
  labels?: Partial<Record<LabelKey, string>>;
}

/** The view's file, read again when its revision changes, and its texts. */
export function useFile({ client, surfaceId }: ComponentProps): { reading: Reading; t: Translate } {
  const { uri, rev, title = "", labels, reading: only } = useModel(client, surfaceId) as Model;
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  useEffect(() => {
    if (!uri) return;
    let live = true;
    (page ? page.content.read(uri) : Promise.resolve(undefined))
      .then((bytes) => {
        if (!live) return;
        const name = title.split("/").at(-1) || "file";
        setReading(
          bytes?.length
            ? {
                status: "read",
                file: {
                  uri,
                  name,
                  bytes: bytes.slice().buffer as ArrayBuffer,
                  readOnly: !!only,
                },
              }
            : { status: "failed" },
        );
      })
      .catch(() => live && setReading({ status: "failed" }));
    return () => {
      live = false;
    };
  }, [uri, rev, title, only]);
  // the same function while the texts are the same: tools are made with it
  const texts = JSON.stringify(labels ?? {});
  const t = useMemo<Translate>(() => {
    const own = JSON.parse(texts) as Model["labels"];
    return (key) => own?.[key] ?? LABELS[key];
  }, [texts]);
  return { reading, t };
}

const watchTheme = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
};
/** Whether the page is dark (the shell sets the class). */
export const useDark = () =>
  useSyncExternalStore(watchTheme, () => document.documentElement.classList.contains("dark"));

export function Loading({ t }: { t: Translate }) {
  return (
    <p role="status" className="p-4 text-sm text-muted-foreground">
      {t("viewer.loading")}
    </p>
  );
}

export function Failed({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** The viewer's box: all the height its panel leaves, `children` side by side, `foot` below. `bar`
 * is what it has in the page's toolbox beside its tools. */
export function Frame(p: {
  surfaceId: string;
  t: Translate;
  uri: string;
  bar?: ReactNode;
  /** Above the file: a question it waits on. */
  top?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="sw-fill flex min-w-0 flex-col overflow-hidden bg-background">
      <ToolControls surfaceId={p.surfaceId}>
        {p.bar}
        <OfferedActions key={p.uri} t={p.t} uri={p.uri} />
      </ToolControls>
      {p.top}
      <div className="relative flex min-h-0 flex-1">{p.children}</div>
      {p.foot}
    </div>
  );
}

/** "…": what other fragments offer on the file (its versions), as in the explorer's menu; asked
 * when it opens, and there only when something is offered. */
export function OfferedActions({ t, uri }: { t: Translate; uri: string }) {
  const [actions, setActions] = useState<readonly FileAction[]>([]);
  const ask = () =>
    (page?.run(FileActionsFor.id, { uris: [uri] }) as Promise<{ actions: FileAction[] }>)
      ?.then((offered) => setActions(offered.actions))
      .catch(() => setActions([]));
  useEffect(() => void ask(), [uri]);
  if (!actions.length) return null;
  const label = t("viewer.more");
  return (
    <DropdownMenu onOpenChange={(open) => open && ask()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} title={label}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {actions.map((a) => (
          <DropdownMenuItem
            key={`${a.command} ${a.title}`}
            onSelect={() => void page?.run(a.command, a.args).catch(notify)}
          >
            {a.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
/** A message in the page's corner. */
export const tell = (level: "info" | "error", message: string) =>
  void page?.run("system.workbench/notify", { level, message }).catch(() => {});
/** An action that fails says so, as a menu's does. */
export const notify = (e: Error) => tell("error", e.message);

/** What the reader asked to see (an outline's entry, a slide), kept until they move the file
 * themselves: near the file's end it cannot come to the top, and what is there instead would be
 * taken for it. `moves` goes on the element the file scrolls in. */
export function useAsked<T>() {
  const [asked, ask] = useState<T>();
  const moves = useMemo(() => {
    const moved = () => ask(undefined);
    return {
      onWheelCapture: moved,
      onTouchMoveCapture: moved,
      onPointerDownCapture: moved,
      onKeyDownCapture: moved,
    };
  }, []);
  return { asked, ask, moves };
}

export type Zoom = number | "automatic" | "fit-width" | "fit-page";
export const isZoom = (v: unknown): v is Zoom =>
  typeof v === "number" ? v > 0 : ["automatic", "fit-width", "fit-page"].includes(v as string);
const STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];

const lower = (percent: number) => STEPS.filter((s) => s < Math.round(percent)).at(-1);
const higher = (percent: number) => STEPS.find((s) => s > Math.round(percent));

/** The viewers' tools, in the toolbox and the View menu: the thumbnails, the page, the zoom
 * (`percent` is the level in force, a fitted one's too). */
export function useViewTools(
  t: Translate,
  controls: {
    strip?: { on: boolean; onChange(on: boolean): void };
    pages?: { of: "page" | "slide"; page: number; count: number; onGo(page: number): void };
    zoom: { zoom: Zoom; percent: number; fits?: boolean; onZoom(zoom: Zoom): void };
  },
): readonly EditorTool[] {
  const live = useRef(controls);
  live.current = controls;
  const { strip, pages, zoom } = controls;
  const on = strip?.on;
  const of = pages?.of;
  const first = !pages || pages.page <= 1;
  const last = !pages || pages.page >= pages.count;
  const [down, up] = [lower(zoom.percent), higher(zoom.percent)];
  const { fits, zoom: level } = zoom;
  const [page, count, percent] = [pages?.page ?? 0, pages?.count ?? 0, Math.round(zoom.percent)];
  return useMemo(() => {
    const tool = (
      group: string,
      id: string,
      key: LabelKey,
      icon: string | undefined,
      run: () => void,
      more: Partial<EditorTool> = {},
    ): EditorTool => ({
      id,
      label: t(key),
      ...(icon ? { icon } : {}),
      group,
      menu: "view",
      run,
      ...more,
    });
    const go = (n: number) => {
      movedOn();
      live.current.pages?.onGo(n);
    };
    const step = (by: number) => () =>
      go(Math.min(count, Math.max(1, (live.current.pages?.page ?? 1) + by)));
    const to = (level: Zoom | undefined) => () =>
      level === undefined ? undefined : live.current.zoom.onZoom(level);
    return [
      ...(on === undefined
        ? []
        : [
            tool(
              "strip",
              "thumbnails",
              "viewer.thumbnails",
              "panel-left",
              () => live.current.strip?.onChange(!on),
              { pressed: on },
            ),
          ]),
      ...(of
        ? [
            tool(
              "pages",
              "previous-page",
              of === "slide" ? "viewer.previousSlide" : "viewer.previousPage",
              "chevron-left",
              step(-1),
              { enabled: !first },
            ),
            {
              id: "page",
              label: t(of === "slide" ? "viewer.slide" : "viewer.page"),
              group: "pages",
              menu: "view",
              value: { type: "number", is: count ? page : undefined, min: 1, max: count, set: go },
            } satisfies EditorTool,
            tool(
              "pages",
              "next-page",
              of === "slide" ? "viewer.nextSlide" : "viewer.nextPage",
              "chevron-right",
              step(1),
              { enabled: !last },
            ),
          ]
        : []),
      tool("zoom", "zoom-out", "viewer.zoomOut", "zoom-out", to(down), {
        enabled: down !== undefined,
      }),
      {
        id: "zoom",
        label: t("viewer.zoom"),
        group: "zoom",
        menu: "view",
        value: {
          type: "choice",
          is: level === "fit-width" || level === "fit-page" ? level : String(percent),
          choices: [
            ...(fits
              ? [
                  { id: "fit-width", label: t("viewer.fitWidth") },
                  { id: "fit-page", label: t("viewer.fitPage") },
                ]
              : []),
            ...[...new Set([...STEPS, percent])]
              .sort((a, b) => a - b)
              .map((s) => ({ id: String(s), label: `${s}%` })),
          ],
          set: (id) => to(id === "fit-width" || id === "fit-page" ? id : Number(id))(),
        },
      } satisfies EditorTool,
      tool("zoom", "zoom-in", "viewer.zoomIn", "zoom-in", to(up), { enabled: up !== undefined }),
    ];
  }, [t, on, of, page, count, first, last, down, up, percent, fits, level]);
}

/** The width a thumbnail may take. */
export const THUMBNAIL = PAGE_THUMBNAIL;

/** The size of a thumbnail in that room, of a page or a slide of this shape. */
export function fitted({ width, height }: { width: number; height: number }) {
  const scale = Math.min(THUMBNAIL.width / width, THUMBNAIL.height / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const NONE: readonly number[] = [];

/** The sizes a text like "112x63,112x63" says: an engine gives new objects each time it draws. */
export const sizesIn = (shape: string): DocumentPages["sizes"] =>
  (shape ? shape.split(",") : []).map((size) => {
    const [width = 0, height = 0] = size.split("x").map(Number);
    return { width, height };
  });

/** The document's pages for the page's Outline, where the engine draws a thumbnail in any element. */
export function usePages(p: {
  t: Translate;
  of: "page" | "slide";
  sizes: DocumentPages["sizes"];
  active: number;
  onGo(page: number): void;
  draw: DocumentPages["draw"];
}): DocumentPages {
  const { t, of, sizes, active, draw } = p;
  const onGo = useRef(p.onGo);
  onGo.current = p.onGo;
  return useMemo<DocumentPages>(
    () => ({
      title: t(of === "slide" ? "viewer.slides" : "viewer.pages"),
      item: t(of === "slide" ? "viewer.slide" : "viewer.page"),
      sizes,
      active,
      draw,
      go: (page) => onGo.current(page),
    }),
    [t, of, sizes, active, draw],
  );
}

/** The document's pages for the page's Outline, by thumbnails that `render` (an index, from 0)
 * draws in the viewer's own tree. `drawn` goes in what the viewer draws; `inSight`: the indexes of
 * those the Outline shows now. */
export function useOutlinePages(p: {
  t: Translate;
  of: "page" | "slide";
  sizes: DocumentPages["sizes"];
  active: number;
  onGo(page: number): void;
  render(index: number): ReactNode;
}): { pages: DocumentPages; drawn: ReactNode; inSight: readonly number[] } {
  const { t, of, sizes, active } = p;
  const [hosts, setHosts] = useState<ReadonlyMap<number, HTMLElement>>(new Map());
  const draw = useCallback((page: number, into: HTMLElement) => {
    const index = page - 1;
    setHosts((all) => new Map(all).set(index, into));
    return () =>
      setHosts((all) => {
        // drawn in another element by now
        if (all.get(index) !== into) return all;
        const rest = new Map(all);
        rest.delete(index);
        return rest;
      });
  }, []);
  const pages = usePages({ t, of, sizes, active, draw, onGo: p.onGo });
  const inSight = useMemo(() => (hosts.size ? [...hosts.keys()] : NONE), [hosts]);
  const drawn = [...hosts].map(([index, host]) => createPortal(p.render(index), host, index));
  return { pages, drawn, inSight };
}

/** The strip of thumbnails: only those in sight are drawn (`onWindow` names them). */
export function Thumbnails(p: {
  label: string;
  /** "Page", "Slide": what each one is. */
  item: string;
  heights: readonly number[];
  active: number;
  onWindow(indexes: number[]): void;
  onGo(page: number): void;
  children(index: number): ReactNode;
}) {
  const scroller = useRef<HTMLElement>(null);
  const rows = useVirtualizer({
    count: p.heights.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (p.heights[i] ?? THUMBNAIL.height) + 32,
    overscan: 2,
  });
  const items = rows.getVirtualItems();
  const shown = items.map((i) => i.index).join(",");
  const { onWindow } = p;
  useEffect(() => onWindow(shown ? shown.split(",").map(Number) : []), [shown, onWindow]);
  // a size known later (the engine measures its pages), and the page being read kept in sight
  const sizes = p.heights.join(",");
  useEffect(() => rows.measure(), [sizes, rows]);
  useEffect(() => rows.scrollToIndex(p.active - 1, { align: "auto" }), [p.active, rows]);
  return (
    <nav
      ref={scroller}
      aria-label={p.label}
      className="w-36 shrink-0 overflow-y-auto border-e bg-muted/40"
    >
      <div className="relative w-full" style={{ height: rows.getTotalSize() }}>
        {items.map((row) => (
          <button
            key={row.key}
            type="button"
            aria-label={`${p.item} ${row.index + 1}`}
            aria-current={row.index + 1 === p.active ? "page" : undefined}
            onClick={() => {
              movedOn();
              p.onGo(row.index + 1);
            }}
            className="group absolute inset-x-0 top-0 flex flex-col items-center gap-1 pt-2 text-xs text-muted-foreground outline-none"
            style={{ transform: `translateY(${row.start}px)`, height: row.size }}
          >
            <span
              className={cn(
                "overflow-hidden rounded-sm border bg-white group-focus-visible:ring-2 group-focus-visible:ring-ring",
                row.index + 1 === p.active && "ring-2 ring-primary",
              )}
            >
              {p.children(row.index)}
            </span>
            {row.index + 1}
          </button>
        ))}
      </div>
    </nav>
  );
}
