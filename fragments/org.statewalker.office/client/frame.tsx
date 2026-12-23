// What the three viewers share: the file's bytes read through the page's content route, the page's
// theme, and the frame around an engine (a bar with the page number and the zoom, a strip of
// thumbnails, a message instead of the file).

import type { ClientContext } from "@statewalker/core.sdk/client";
import { useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  NativeSelect,
  Toggle,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PanelLeftIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LABELS, type LabelKey } from "../src/labels.js";

/** The page's context (its content route, as its member), once the page shows its runtime. */
let page: ClientContext | undefined;
export const setPage = (context: ClientContext) => {
  page = context;
};

export type Translate = (key: LabelKey) => string;

/** A file, read: its bytes in a buffer of their own (an engine may hand it to its worker). */
export interface OfficeFile {
  name: string;
  bytes: ArrayBuffer;
}
type Reading = { status: "loading" } | { status: "failed" } | { status: "read"; file: OfficeFile };

interface Model {
  uri?: string;
  rev?: string;
  title?: string;
  labels?: Partial<Record<LabelKey, string>>;
}

/** The view's file, read again when its revision changes, and its texts. */
export function useFile({ client, surfaceId }: ComponentProps): { reading: Reading; t: Translate } {
  const { uri, rev, title = "", labels } = useModel(client, surfaceId) as Model;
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
            ? { status: "read", file: { name, bytes: bytes.slice().buffer as ArrayBuffer } }
            : { status: "failed" },
        );
      })
      .catch(() => live && setReading({ status: "failed" }));
    return () => {
      live = false;
    };
  }, [uri, rev, title]);
  return { reading, t: (key) => labels?.[key] ?? LABELS[key] };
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

/** The keys that act on what is selected in the file. The application has the same ones for the file
 * selected in the explorer: pressed on a cell, Delete must not offer to delete the workbook. */
const ownKey = (e: KeyboardEvent) =>
  e.ctrlKey || e.metaKey
    ? /^[acvxyz]$/i.test(e.key)
    : /^(Delete|Backspace|F2)$/.test(e.key);

/** The viewer's box: all the height its panel leaves, the bar above, `children` side by side,
 * `foot` below. */
export function Frame(p: { bar: ReactNode; foot?: ReactNode; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only keeps keys from going further
    <div
      className="sw-fill flex min-w-0 flex-col overflow-hidden rounded-md border bg-background"
      onKeyDown={(e) => ownKey(e.nativeEvent) && e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-2 border-b px-2 py-1">{p.bar}</div>
      <div className="relative flex min-h-0 flex-1">{p.children}</div>
      {p.foot}
    </div>
  );
}

export function ThumbnailsToggle(p: { t: Translate; on: boolean; onChange(on: boolean): void }) {
  const label = p.t("viewer.thumbnails");
  return (
    <Toggle size="sm" pressed={p.on} onPressedChange={p.onChange} aria-label={label} title={label}>
      <PanelLeftIcon />
    </Toggle>
  );
}

/** "‹ 3 / 12 ›": where the reader is, and the way to another page. */
export function PageControl(p: {
  t: Translate;
  label: string;
  page: number;
  count: number;
  onGo(page: number): void;
}) {
  const [typed, setTyped] = useState<string>();
  const go = (n: number) => p.onGo(Math.min(p.count, Math.max(1, n)));
  const take = () => {
    const n = Number.parseInt(typed ?? "", 10);
    setTyped(undefined);
    if (n) go(n);
  };
  return (
    <div className="flex items-center gap-1 text-sm tabular-nums">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={p.t("viewer.previous")}
        disabled={p.page <= 1}
        onClick={() => go(p.page - 1)}
      >
        <ChevronLeftIcon />
      </Button>
      <input
        aria-label={p.label}
        inputMode="numeric"
        className="h-7 w-10 rounded-md border bg-transparent text-center"
        value={typed ?? (p.count ? p.page : "")}
        disabled={!p.count}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={take}
        onKeyDown={(e) => e.key === "Enter" && take()}
      />
      <span className="text-muted-foreground">/ {p.count || "–"}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={p.t("viewer.next")}
        disabled={p.page >= p.count}
        onClick={() => go(p.page + 1)}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  );
}

export type Zoom = number | "automatic" | "fit-width" | "fit-page";
const STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400];

/** Zoom out, the level, zoom in. `percent` is the level in force (a fitted one's too). */
export function ZoomControl(p: {
  t: Translate;
  zoom: Zoom;
  percent: number;
  fits?: boolean;
  onZoom(zoom: Zoom): void;
}) {
  const percent = Math.round(p.percent);
  const down = STEPS.filter((s) => s < percent).at(-1);
  const up = STEPS.find((s) => s > percent);
  const fitted = p.zoom === "fit-width" || p.zoom === "fit-page";
  return (
    <div className="ms-auto flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={p.t("viewer.zoomOut")}
        disabled={down === undefined}
        onClick={() => down && p.onZoom(down)}
      >
        <ZoomOutIcon />
      </Button>
      <NativeSelect
        aria-label={p.t("viewer.zoom")}
        className="h-7 w-auto py-0 text-sm"
        value={fitted ? String(p.zoom) : String(percent)}
        onChange={(e) => {
          const value = e.target.value;
          p.onZoom(value === "fit-width" || value === "fit-page" ? value : Number(value));
        }}
      >
        {p.fits ? <option value="fit-width">{p.t("viewer.fitWidth")}</option> : null}
        {p.fits ? <option value="fit-page">{p.t("viewer.fitPage")}</option> : null}
        {[...new Set([...STEPS, percent])]
          .sort((a, b) => a - b)
          .map((s) => (
            <option key={s} value={s}>
              {s}%
            </option>
          ))}
      </NativeSelect>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={p.t("viewer.zoomIn")}
        disabled={up === undefined}
        onClick={() => up && p.onZoom(up)}
      >
        <ZoomInIcon />
      </Button>
    </div>
  );
}

/** The width a thumbnail may take. */
export const THUMBNAIL = { width: 112, height: 150 };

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
            onClick={() => p.onGo(row.index + 1)}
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
