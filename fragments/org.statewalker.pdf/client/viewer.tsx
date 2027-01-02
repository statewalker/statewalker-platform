// PDF files on EmbedPDF's plugins, as Extend's viewer (https://www.extend.ai/ui, MIT) puts them
// together: the pages one under another, drawn as they come into view, with their text to select,
// copy and find, and their links. The controls are in the page's toolbox, the bookmarks in its
// Outline.

import { createPluginRegistration } from "@embedpdf/core";
import { EmbedPDF } from "@embedpdf/core/react";
import {
  type PdfDocumentObject,
  PdfErrorCode,
  type PdfErrorReason,
  type Rotation,
} from "@embedpdf/models";
import {
  DocumentManagerPluginPackage,
  useDocumentManagerCapability,
} from "@embedpdf/plugin-document-manager/react";
import {
  GlobalPointerProvider,
  InteractionManagerPluginPackage,
  PagePointerProvider,
} from "@embedpdf/plugin-interaction-manager/react";
import { RenderLayer, RenderPluginPackage } from "@embedpdf/plugin-render/react";
import { Rotate, RotatePluginPackage, useRotate } from "@embedpdf/plugin-rotate/react";
import {
  type PageLayout,
  Scroller,
  ScrollPluginPackage,
  useScroll,
  useScrollCapability,
} from "@embedpdf/plugin-scroll/react";
import { SearchLayer, SearchPluginPackage } from "@embedpdf/plugin-search/react";
import {
  SelectionLayer,
  SelectionPluginPackage,
  useSelectionCapability,
} from "@embedpdf/plugin-selection/react";
import { TilingLayer, TilingPluginPackage } from "@embedpdf/plugin-tiling/react";
import { Viewport, ViewportPluginPackage } from "@embedpdf/plugin-viewport/react";
import {
  useZoom,
  ZoomGestureWrapper,
  type ZoomLevel,
  ZoomPluginPackage,
} from "@embedpdf/plugin-zoom/react";
import { type DocumentPlace, type EditorTool, headingEntries } from "@statewalker/core.sdk/client";
import {
  useDocument,
  useInstanceState,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import { Button, Input } from "@statewalker/core.ui.view-shadcn";
import {
  Failed,
  Frame,
  Loading,
  type OfficeFile,
  Thumbnails,
  type Translate,
  useAsked,
  useFile,
  useOutlinePages,
  useViewTools,
  type Zoom,
} from "@statewalker/fragment.office/frame";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { Undo2Icon } from "lucide-react";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PageTool } from "../src/api.js";
import { LABELS, type LabelKey } from "../src/labels.js";
import { type Engine, newEngine } from "./engine.js";
import { FindBar } from "./find.js";
import { FoundLayer, useFound } from "./found.js";
import { Links } from "./links.js";
import { Marks, type MarksState, useMarks } from "./marks.js";
import { type Bookmark, bookmarkAt, flatBookmarks, type Place } from "./targets.js";
import { PageThumbnail, PageThumbnails, thumbnailSize } from "./thumbnail.js";

/** The largest file opened (bytes): PDFium holds all of it, and at most 2 GB. */
const MAX_SIZE = 500 * 1024 * 1024;
/** The most pages: the viewer holds a place for each. */
const MAX_PAGES = 20_000;
/** How long PDFium may take to open a file (ms): a crafted one can keep it busy without end. */
const OPENING = 30_000;
const GAP = 16;
/** What is shown of a page above the words gone to, in its points. */
const ABOVE = 96;
const DOCUMENT = "pdf";
const AUTOMATIC = "automatic" as ZoomLevel;

export type T = (key: LabelKey) => string;
/** The frame's texts: it asks for keys of the viewers it serves, and those it uses here are ours. */
const frameText = (t: T) => t as Translate;
/** Where the reader is: a changed file is opened there again, and so is the view drawn anew. */
interface Reading {
  /** The first page in sight, and how far down it. */
  page: number;
  y?: number;
  zoom: ZoomLevel;
  rotation?: Rotation;
}
const isReading = (v: unknown): v is Reading => {
  const { page, y = 0, zoom } = (v ?? {}) as Partial<Reading>;
  return Number.isInteger(page) && Number.isFinite(y) && /^(string|number)$/.test(typeof zoom);
};

const plugins = () => [
  createPluginRegistration(DocumentManagerPluginPackage),
  createPluginRegistration(ViewportPluginPackage, { viewportGap: GAP }),
  createPluginRegistration(ScrollPluginPackage, { defaultPageGap: GAP, defaultBufferSize: 2 }),
  createPluginRegistration(RenderPluginPackage, { withAnnotations: true, withForms: true }),
  createPluginRegistration(TilingPluginPackage, { tileSize: 768, overlapPx: 2.5, extraRings: 0 }),
  createPluginRegistration(InteractionManagerPluginPackage),
  createPluginRegistration(SelectionPluginPackage, { marquee: { enabled: false } }),
  createPluginRegistration(SearchPluginPackage, { showAllResults: true }),
  createPluginRegistration(ZoomPluginPackage, {
    // a number here leaves the pages unlaid: a kept zoom is asked for once they are
    defaultZoomLevel: AUTOMATIC,
    minZoom: 0.1,
    maxZoom: 4,
  }),
  createPluginRegistration(RotatePluginPackage),
];

export default function PdfViewer(props: ComponentProps) {
  const { reading } = useFile(props);
  const { labels, tools } = useModel(props.client, props.surfaceId) as {
    labels?: Partial<Record<LabelKey, string>>;
    tools?: PageTool[];
  };
  const t = useCallback((key: LabelKey) => labels?.[key] ?? LABELS[key] ?? key, [labels]) as T;
  const state = useInstanceState(props.surfaceId);
  const [first] = useState((): Reading => {
    const kept = state.get("reading");
    return isReading(kept) ? kept : { page: 1, zoom: AUTOMATIC };
  });
  const at = useRef(first);
  useEffect(() => state.keep("reading", () => at.current), [state]);
  /** One key per file read: a changed file is opened from the start, by an engine of its own. */
  const file = reading.status === "read" ? reading.file : undefined;
  const opened = useRef({ file, n: 0 });
  if (opened.current.file !== file) opened.current = { file, n: opened.current.n + 1 };
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (!file) return <Loading t={frameText(t)} />;
  if (file.bytes.byteLength > MAX_SIZE) return <Failed>{t("viewer.tooLarge")}</Failed>;
  return (
    <Opened
      key={opened.current.n}
      surfaceId={props.surfaceId}
      file={file}
      t={t}
      at={at}
      drawing={tools}
      onDrawn={(context) => props.client.run(props.surfaceId, { name: "drawn", context })}
    />
  );
}

interface FileProps {
  surfaceId: string;
  file: OfficeFile;
  t: T;
  at: RefObject<Reading>;
  /** What can be drawn on the pages, for other fragments. */
  drawing?: PageTool[];
  onDrawn(what: Record<string, unknown>): Promise<unknown>;
}

function Opened(p: FileProps) {
  const [engine, setEngine] = useState<Engine>();
  const [registrations] = useState(plugins);
  useEffect(() => {
    const made = newEngine();
    setEngine(made);
    return () => void made.destroy?.();
  }, []);
  if (!engine) return <Loading t={frameText(p.t)} />;
  return (
    <EmbedPDF engine={engine} plugins={registrations}>
      <Opening {...p} engine={engine} />
    </EmbedPDF>
  );
}

type State =
  | { status: "opening" }
  | { status: "shown"; pdf: PdfDocumentObject }
  | { status: "locked"; tried: boolean }
  | { status: "refused"; why: "viewer.unreadable" | "viewer.tooLarge" };

/** Opens the file, asking for its password when it has one. */
function Opening(p: FileProps & { engine: Engine }) {
  const { provides: manager } = useDocumentManagerCapability();
  const [state, setState] = useState<State>({ status: "opening" });
  const { engine, file, t } = p;

  const open = useCallback(
    (password?: string) => {
      if (!manager) return;
      setState({ status: "opening" });
      const timer = setTimeout(() => {
        engine.destroy?.();
        setState({ status: "refused", why: "viewer.unreadable" });
      }, OPENING);
      const refused = ({ reason }: { reason: PdfErrorReason }) => {
        clearTimeout(timer);
        setState((s) => {
          if (s.status === "refused") return s;
          return reason?.code === PdfErrorCode.Password
            ? { status: "locked", tried: password !== undefined }
            : { status: "refused", why: "viewer.unreadable" };
        });
      };
      const task =
        password === undefined
          ? manager.openDocumentBuffer({
              buffer: file.bytes,
              name: file.name,
              documentId: DOCUMENT,
            })
          : manager.retryDocument(DOCUMENT, { password });
      task.wait(
        (answer) =>
          answer.task.wait((pdf) => {
            clearTimeout(timer);
            setState(
              pdf.pageCount > MAX_PAGES
                ? { status: "refused", why: "viewer.tooLarge" }
                : { status: "shown", pdf },
            );
          }, refused),
        refused,
      );
      return () => clearTimeout(timer);
    },
    [manager, engine, file],
  );
  useEffect(() => open(), [open]);

  if (state.status === "refused") return <Failed>{t(state.why)}</Failed>;
  if (state.status === "opening") return <Loading t={frameText(t)} />;
  if (state.status === "locked") return <Password t={t} wrong={state.tried} onGiven={open} />;
  return <Pages {...p} pdf={state.pdf} />;
}

function Password(p: { t: T; wrong: boolean; onGiven(password: string): void }) {
  const [typed, setTyped] = useState("");
  const { t } = p;
  return (
    <form
      className="flex max-w-sm flex-col gap-2 p-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed) p.onGiven(typed);
      }}
    >
      <p>{t("viewer.locked")}</p>
      <div className="flex gap-2">
        <Input
          type="password"
          autoComplete="off"
          aria-label={t("viewer.password")}
          placeholder={t("viewer.password")}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <Button type="submit" disabled={!typed}>
          {t("viewer.open")}
        </Button>
      </div>
      {p.wrong ? (
        <p role="alert" className="text-destructive">
          {t("viewer.wrongPassword")}
        </p>
      ) : null}
    </form>
  );
}

function Pages(p: FileProps & { engine: Engine; pdf: PdfDocumentObject }) {
  const { surfaceId, file, t, at, engine, pdf } = p;
  const { state: scrolled, provides: scroll } = useScroll(DOCUMENT);
  const { state: zoomed, provides: zoom } = useZoom(DOCUMENT);
  const { rotation, provides: rotate } = useRotate(DOCUMENT);
  const { provides: selection } = useSelectionCapability();
  const [strip, setStrip] = useViewState(surfaceId, "strip", false);
  const [finding, setFinding] = useState(false);
  const [selected, setSelected] = useState(false);
  const marks = useMarks(useCallback((page: number) => pdf.pages[page - 1]?.rotation ?? 0, [pdf]));
  const [bookmarks, setBookmarks] = useState<readonly Bookmark[]>([]);
  const places = useRef(bookmarks);
  places.current = bookmarks;
  const page = scrolled.currentPage;
  /** The bookmark read: the last one before what is at the top. */
  const [reading, setReading] = useState(-1);
  const { asked, ask, moves } = useAsked<number>();

  /** The place just gone to, until its scroll is told. */
  const going = useRef<Place>(undefined);
  /** The place to go to again, once a zoom is drawn. */
  const again = useRef<Place>(undefined);
  const go = useCallback(
    (to: Place) => {
      const { page: pageNumber, y } = to;
      ask(undefined);
      going.current = to;
      scroll?.scrollToPage({
        pageNumber,
        ...(y ? { pageCoordinates: { x: 0, y } } : {}),
        behavior: "instant",
      });
      // the viewport scrolls in the next frame, and is told of it in the one after
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (going.current === to) going.current = undefined;
        }),
      );
    },
    [scroll, ask],
  );
  // a zoom scrolls to keep what it last knew in sight: it does not know yet where the reader just went
  useEffect(
    () =>
      zoom?.onZoomChange(() => {
        again.current = going.current;
      }),
    [zoom],
  );

  // turned pages are laid out anew: the reader stays on the page
  const turning = useRef<number>(undefined);
  // the file is opened where the reader was
  const from = useRef<Reading | undefined>(at.current);
  const { provides: scrolling } = useScrollCapability();
  useEffect(
    () =>
      scrolling?.onLayoutReady(({ isInitial }) => {
        const to = from.current;
        if (!isInitial || !to) return;
        from.current = undefined;
        if (to.zoom !== AUTOMATIC) zoom?.requestZoom(to.zoom);
        const page = Math.min(to.page, pdf.pageCount);
        if (to.rotation) {
          turning.current = page;
          rotate?.setRotation(to.rotation);
        } else if (page > 1 || to.y) go({ page, y: page === to.page ? (to.y ?? 0) : 0 });
      }),
    [scrolling, zoom, rotate, go, pdf],
  );
  const found = useFound(engine, pdf);
  const { show: markFound } = found;
  const goTo = useCallback(
    ({ page: to, found }: DocumentPlace) => {
      if (!to) return;
      const there = Math.min(to, pdf.pageCount);
      const at = (y: number) => {
        // the pages are not laid out yet
        if (from.current) from.current = { ...from.current, page: there, y };
        else go({ page: there, y });
      };
      at(0);
      // what was found further down the page, with some lines above it
      markFound(there, to === there ? found : undefined, (y) => at(Math.max(0, y - ABOVE)));
    },
    [go, pdf, markFound],
  );
  const { zoomLevel } = zoomed;
  const state = useInstanceState(surfaceId);
  useEffect(() => {
    if (from.current) return;
    at.current = { ...at.current, zoom: zoomLevel, rotation };
    state.changed();
    const to = again.current;
    again.current = undefined;
    if (to) go(to);
  }, [zoomLevel, rotation, at, state, go]);
  useEffect(
    () =>
      scrolling?.onScroll(({ metrics }) => {
        const [first] = metrics.pageVisibilityMetrics;
        if (from.current || !first) return;
        // the plugin counts from the page's top without the gap above the first one
        const { scaled, viewportY } = first;
        const y = (scaled.pageY - viewportY - GAP) / scaled.scale;
        at.current = { ...at.current, page: first.pageNumber, y };
        setReading(bookmarkAt(places.current, { page: first.pageNumber, y }));
        state.changed();
      }),
    [scrolling, at, state],
  );

  useEffect(() => {
    const to = turning.current;
    if (to === undefined) return;
    const frame = requestAnimationFrame(() => {
      turning.current = undefined;
      go({ page: to, y: 0 });
    });
    return () => cancelAnimationFrame(frame);
  }, [rotation, go]);

  useEffect(() => {
    let live = true;
    engine.getBookmarks(pdf).wait(
      (found) => live && setBookmarks(flatBookmarks(found.bookmarks, pdf)),
      () => {}, // no outline
    );
    return () => {
      live = false;
    };
  }, [engine, pdf]);

  useEffect(
    () => selection?.forDocument(DOCUMENT).onSelectionChange((range) => setSelected(!!range)),
    [selection],
  );

  const sizes = useMemo(() => pdf.pages.map((of) => thumbnailSize(of, rotation)), [pdf, rotation]);
  const [thumbnails, setThumbnails] = useState<PageThumbnails>();
  useEffect(() => {
    const made = new PageThumbnails(engine, pdf);
    setThumbnails(made);
    return () => made.dispose();
  }, [engine, pdf]);
  const thumbnail = (i: number) =>
    thumbnails ? (
      <PageThumbnail thumbnails={thumbnails} page={pdf.pages[i]} rotation={rotation} />
    ) : null;
  const listed = useOutlinePages({
    t: frameText(t),
    of: "page",
    sizes,
    active: page,
    onGo: (n) => go({ page: n, y: 0 }),
    render: thumbnail,
  });
  const { pages } = listed;
  const headings = useMemo(() => headingEntries(bookmarks), [bookmarks]);
  const active = headings.ids[asked ?? reading];
  const outline = useMemo(
    () => ({
      entries: headings.entries,
      active,
      pages,
      go(id: string) {
        const n = headings.ids.indexOf(id);
        const place = bookmarks[n]?.place;
        if (!place) return;
        go(place);
        ask(n);
      },
    }),
    [headings, active, bookmarks, ask, go, pages],
  );
  const own = useMemo<EditorTool[]>(
    () => [
      {
        id: "find",
        label: t("viewer.find"),
        icon: "search",
        group: "find",
        menu: "edit",
        key: "Ctrl+F",
        pressed: finding,
        run: () => setFinding((on) => !on),
      },
      {
        id: "copy-text",
        label: t("viewer.copy"),
        group: "clipboard",
        menu: "edit",
        menuOnly: true,
        key: "Ctrl+C",
        enabled: selected,
        run: () => selection?.forDocument(DOCUMENT).copyToClipboard(),
      },
    ],
    [t, finding, selected, selection],
  );
  const level = zoomed.zoomLevel;
  const percent = zoomed.currentZoomLevel * 100;
  const zooming = {
    zoom: (typeof level === "number" ? percent : level) as Zoom,
    percent,
    fits: true,
    onZoom: (z: Zoom) => zoom?.requestZoom((typeof z === "number" ? z / 100 : z) as ZoomLevel),
  };
  const viewing = useViewTools(t as Translate, {
    strip: { on: strip, onChange: setStrip },
    pages: { of: "page", page, count: pdf.pageCount, onGo: (n) => go({ page: n, y: 0 }) },
    zoom: zooming,
  });
  const turn = useRef(() => {});
  turn.current = () => {
    turning.current = page;
    rotate?.rotateForward();
  };
  const marking = useRef(marks);
  marking.current = marks;
  const { drawing } = p;
  const tools = useMemo<EditorTool[]>(
    () => [
      ...own,
      ...(drawing ?? []).map(({ draws, label }) => ({
        id: `mark-${draws}`,
        label,
        icon: draws === "lines" ? "signature" : "square-dashed",
        group: "areas",
        menu: "edit" as const,
        pressed: marks.on === draws,
        run: () => marking.current.toggle(draws),
      })),
      ...viewing,
      {
        id: "rotate",
        label: t("viewer.rotate"),
        icon: "rotate-cw",
        group: "zoom",
        menu: "view",
        run: () => turn.current(),
      },
    ],
    [own, viewing, t, drawing, marks.on],
  );
  useDocument(surfaceId, { tools, outline, goTo });

  const renderPage = useCallback(
    ({ pageIndex }: PageLayout) => (
      <Rotate documentId={DOCUMENT} pageIndex={pageIndex}>
        <PagePointerProvider
          documentId={DOCUMENT}
          pageIndex={pageIndex}
          data-page={pageIndex + 1}
          // the browser's own selection would colour the page's images
          className="select-none bg-white shadow-xs"
        >
          {/* the whole page, coarse, until its tiles are drawn */}
          <RenderLayer
            documentId={DOCUMENT}
            pageIndex={pageIndex}
            scale={0.5}
            dpr={1}
            className="pointer-events-none absolute inset-0 size-full"
          />
          <TilingLayer
            documentId={DOCUMENT}
            pageIndex={pageIndex}
            className="pointer-events-none"
          />
          <SearchLayer
            documentId={DOCUMENT}
            pageIndex={pageIndex}
            className="pointer-events-none"
          />
          <FoundLayer found={found} documentId={DOCUMENT} page={pageIndex + 1} />
          <SelectionLayer documentId={DOCUMENT} pageIndex={pageIndex} />
          <Links engine={engine} pdf={pdf} documentId={DOCUMENT} pageIndex={pageIndex} onGo={go} />
          <Marks marks={marks} documentId={DOCUMENT} page={pageIndex + 1} />
        </PagePointerProvider>
      </Rotate>
    ),
    [engine, pdf, go, marks, found],
  );

  return (
    <Frame
      surfaceId={surfaceId}
      t={frameText(t)}
      uri={file.uri}
      bar={
        <>
          <Drawn tools={p.drawing} marks={marks} t={t} onDrawn={p.onDrawn} />
          {finding ? (
            <FindBar t={t} documentId={DOCUMENT} onGo={go} onClose={() => setFinding(false)} />
          ) : null}
        </>
      }
    >
      {strip ? (
        <Thumbnails
          label={t("viewer.thumbnails")}
          item={t("viewer.page")}
          heights={sizes.map((s) => s.height)}
          active={page}
          onWindow={nothing}
          onGo={(n) => go({ page: n, y: 0 })}
        >
          {thumbnail}
        </Thumbnails>
      ) : null}
      {listed.drawn}
      <GlobalPointerProvider documentId={DOCUMENT} className="min-w-0 flex-1">
        {/* the pages are placed by the plugin: the browser would follow a clicked link instead */}
        <Viewport
          documentId={DOCUMENT}
          data-keeps-scroll=""
          {...moves}
          className="size-full overflow-auto bg-muted/40 [overflow-anchor:none]"
        >
          <ZoomGestureWrapper documentId={DOCUMENT}>
            <Scroller documentId={DOCUMENT} renderPage={renderPage} />
          </ZoomGestureWrapper>
        </Viewport>
      </GlobalPointerProvider>
    </Frame>
  );
}

/** What to do with what was drawn, or how to draw it. */
function Drawn(p: { tools?: PageTool[]; marks: MarksState; t: T; onDrawn: FileProps["onDrawn"] }) {
  const { marks, t } = p;
  const tool = p.tools?.find(({ draws }) => draws === marks.on);
  if (!tool) return null;
  const lines = tool.draws === "lines";
  // a line of its own, as high with the hint as with the buttons: the page must not move under the
  // hand that goes on signing
  const row = "flex h-8 w-full items-center gap-1 overflow-x-auto";
  const { length } = lines ? marks.strokes : marks.areas;
  if (!length) {
    const hint = t(lines ? "viewer.linesHint" : "viewer.areasHint");
    return <div className={`${row} text-muted-foreground text-xs`}>{hint}</div>;
  }
  const given = lines ? { strokes: marks.strokes } : { areas: marks.areas };
  return (
    <div className={row}>
      {tool.runs
        .filter(({ one }) => !one || length === 1)
        .map(({ command, label }, i) => (
          <Button
            key={command}
            size="sm"
            variant={i ? "outline" : "default"}
            onClick={() => void p.onDrawn({ command, ...given })}
          >
            {label}
            {lines ? null : ` (${length})`}
          </Button>
        ))}
      {lines ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("viewer.undoLine")}
          title={t("viewer.undoLine")}
          onClick={marks.removeLastLine}
        >
          <Undo2Icon />
        </Button>
      ) : null}
      <Button variant="ghost" size="sm" onClick={marks.clear}>
        {t("viewer.clearAreas")}
      </Button>
    </div>
  );
}

/** The strip draws its thumbnails itself, as they are mounted. */
const nothing = () => {};
