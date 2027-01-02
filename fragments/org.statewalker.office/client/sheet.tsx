// Excel workbooks, and CSV tables made into one (csv.ts), read-only, on Extend's engine
// (@extend-ai/react-xlsx): its grid with formulas' values, charts, images and the sheets' tabs.

import {
  useXlsxViewer,
  useXlsxViewerZoom,
  XlsxViewer,
  XlsxViewerProvider,
} from "@extend-ai/react-xlsx";
import { type DocumentPlace, untilMovedOn } from "@statewalker/core.sdk/client";
import { keysFollow, useDocument, useViewState } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@statewalker/core.ui.view-shadcn";
import { OpenWith } from "@statewalker/system.files/api";
import { decodeText, parseCsv } from "@statewalker/system.files/csv";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { rowOfLine, workbookOf } from "./csv.js";
import { foundCells } from "./found-cells.js";
import {
  currentPage,
  Failed,
  Frame,
  Loading,
  notify,
  type OfficeFile,
  type Translate,
  useDark,
  useFile,
  useViewTools,
  type Zoom,
} from "./frame.js";

const MAX_BYTES = 100 * 1024 * 1024;

export default function SheetViewer(props: ComponentProps) {
  const { reading, t } = useFile(props);
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (reading.status === "loading") return <Loading t={t} />;
  return <Sheet surfaceId={props.surfaceId} file={reading.file} t={t} />;
}

interface Book {
  bytes: ArrayBuffer;
  /** A CSV's rows. */
  rows?: string[][];
}

/** The Text Editor of system.files, which writes what this view only shows. */
const TEXT_EDITOR = "system.files/text-editor";
/** Whether a key would write in a cell, in a program that changes the table. */
const writes = (e: KeyboardEvent) =>
  !e.ctrlKey &&
  !e.metaKey &&
  !e.altKey &&
  (e.key.length === 1 ? e.key !== " " : ["F2", "Backspace", "Delete"].includes(e.key));

/** The cells that hold what was found, in the colours of the other documents' marks, where rows are
 * in those of the engine. */
const FOUND_CELLS =
  "data-found:[--xlsx-highlight-fill:color-mix(in_srgb,var(--sw-found-nearest)_45%,transparent)] data-found:[--xlsx-highlight-border:1px_solid_var(--sw-found-nearest)]";

/** The workbook to show: the file itself, or the one made of a CSV's rows. */
function workbook({ name, bytes }: OfficeFile): Book | undefined {
  if (!/\.(csv|tsv)$/i.test(name)) return { bytes };
  if (bytes.byteLength > MAX_BYTES) return undefined;
  const rows = parseCsv(decodeText(new Uint8Array(bytes)));
  const made = workbookOf(rows);
  return made && { bytes: made.slice().buffer as ArrayBuffer, rows };
}

function Sheet({ surfaceId, file, t }: { surfaceId: string; file: OfficeFile; t: Translate }) {
  const dark = useDark();
  const book = useMemo(() => workbook(file), [file]);
  /** What comes after the cells: Tab goes on from there. */
  const after = useRef<HTMLDivElement>(null);
  const cells = useRef<HTMLDivElement>(null);
  /** The cells have the keys, which came by the keyboard: they say how to leave them. */
  const [keyed, setKeyed] = useState(false);
  /** Someone tried to write in it. */
  const [tried, setTried] = useState(false);
  if (!book) return <Failed>{t("viewer.tooLarge")}</Failed>;
  return (
    <XlsxViewerProvider
      file={book.bytes}
      fileName={file.name.replace(/\.(csv|tsv)$/i, ".xlsx")}
      locale={t("viewer.locale")}
      maxFileSizeBytes={MAX_BYTES}
      readOnly
      allowResizeInReadOnly
    >
      <Frame
        surfaceId={surfaceId}
        t={t}
        uri={file.uri}
        foot={
          <div ref={after} tabIndex={-1} className="-outline-offset-2">
            {tried ? (
              <ReadOnlyNote
                t={t}
                uri={book.rows && file.uri}
                close={() => {
                  setTried(false);
                  after.current?.focus();
                }}
              />
            ) : null}
            {keyed ? (
              <p role="status" className="border-t px-3 py-1 text-xs text-muted-foreground">
                {t("sheet.leave")}
              </p>
            ) : null}
            <SheetTabs />
          </div>
        }
      >
        <SheetDocument surfaceId={surfaceId} t={t} book={book} cells={cells} />
        {/* biome-ignore lint/a11y/noStaticElementInteractions: it hears what the grid in it lets by */}
        <div
          ref={cells}
          className={`flex min-h-0 min-w-0 flex-1 ${FOUND_CELLS}`}
          onDoubleClick={() => setTried(true)}
          onFocus={(e) => setKeyed(e.target.matches(":focus-visible"))}
          onBlur={() => setKeyed(false)}
          onKeyDownCapture={(e) => {
            // the engine keeps Tab for its cells: Escape is the way out of them
            // (a menu of its own has its own Escape)
            const menu = e.currentTarget.querySelector(
              "[role=menu], [role=dialog], [role=listbox]",
            );
            if (e.key !== "Escape" || menu || !after.current) return;
            // one that is drawn elsewhere on the page tells its keys here too
            if (!e.currentTarget.contains(e.target as Node)) return;
            e.preventDefault();
            e.stopPropagation();
            // a press outside the cells is what tells the engine that the keys are no longer its
            // own: until then it takes them from the whole page
            document.body.dispatchEvent(new Event("pointerdown"));
            (
              after.current.querySelector<HTMLElement>("[role=tab][aria-selected=true]") ??
              after.current
            ).focus();
          }}
          onKeyDown={(e) => writes(e) && setTried(true)}
        >
          <XlsxViewer
            className="min-h-0 min-w-0 flex-1"
            height="100%"
            experimentalCanvas
            isDark={dark}
            readOnly
            allowResizeInReadOnly
            rounded={false}
            showDefaultToolbar={false}
            loadingState={<Loading t={t} />}
            errorState={<Failed>{t("viewer.unreadable")}</Failed>}
            fileTooLargeState={<Failed>{t("viewer.tooLarge")}</Failed>}
          />
        </div>
      </Frame>
    </XlsxViewerProvider>
  );
}

/** Said to whoever tries to write in the table; `uri`: the file that can be written as a text. */
function ReadOnlyNote({ t, uri, close }: { t: Translate; uri?: string; close(): void }) {
  return (
    <Alert role="status" className="rounded-none border-x-0 border-b-0">
      <AlertDescription className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">{t("sheet.readOnly")}</span>
        {uri ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              keysFollow();
              void currentPage()?.run(OpenWith.id, { uri, editor: TEXT_EDITOR }).catch(notify);
            }}
          >
            {t("sheet.asText")}
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" onClick={close}>
          {t("sheet.close")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** The zoom in force, and how to change it, which the view keeps. */
function useSheetZoom(surfaceId: string) {
  const { zoomScale, setZoomScale } = useXlsxViewerZoom();
  const [, keep] = useViewState(surfaceId, "zoom", 0);
  const onZoom = (zoom: Zoom) => {
    if (typeof zoom !== "number") return;
    setZoomScale(zoom);
    keep(zoom);
  };
  return { zoom: zoomScale, percent: zoomScale, onZoom };
}

/** What the page knows of a workbook: its tools, its Outline, which lists its
 * sheets, and how to go to rows of one. */
function SheetDocument({
  surfaceId,
  t,
  book,
  cells,
}: {
  surfaceId: string;
  t: Translate;
  book: Book;
  cells: RefObject<HTMLDivElement | null>;
}) {
  const { rows } = book;
  const zoom = useSheetZoom(surfaceId);
  const tools = useViewTools(t, { zoom });
  const [leftAt] = useViewState(surfaceId, "zoom", 0);
  const zoomed = useRef(leftAt);
  const setZoom = useRef(zoom.onZoom);
  setZoom.current = zoom.onZoom;
  const { tabs, activeTabIndex, setActiveTabIndex, highlightRanges, clearHighlightedRanges } =
    useXlsxViewer();
  const names = tabs.map((tab) => tab.name).join("\n");
  // the zoom it was left at, once the engine read the workbook
  const read = tabs.length > 0;
  useEffect(() => {
    if (!read || !zoomed.current) return;
    setZoom.current(zoomed.current);
    zoomed.current = 0;
  }, [read]);
  // the engine gives new functions as it draws: the last one is called
  const show = useRef(setActiveTabIndex);
  show.current = setActiveTabIndex;
  const highlight = useRef(highlightRanges);
  highlight.current = highlightRanges;
  const unmark = useRef(clearHighlightedRanges);
  unmark.current = clearHighlightedRanges;
  /** Stops waiting for the reader to move on from what is marked. */
  const marked = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => marked.current?.(), []);
  // the sheet it was left on, once the engine read the workbook; before a place asked for
  const [sheet, keepSheet] = useViewState(surfaceId, "sheet", "");
  const wanted = useRef<string | undefined>(sheet);
  useEffect(() => {
    if (!names) return;
    const all = names.split("\n");
    const left = wanted.current ? all.indexOf(wanted.current) : -1;
    wanted.current = undefined;
    if (left >= 0 && left !== activeTabIndex) show.current(left);
    else keepSheet(all[activeTabIndex] ?? "");
  }, [names, activeTabIndex, keepSheet]);
  const outline = useMemo(
    () => ({
      entries: names ? names.split("\n").map((label, i) => ({ id: String(i), label })) : [],
      active: String(activeTabIndex),
      go: (id: string) => show.current(Number(id)),
    }),
    [names, activeTabIndex],
  );
  const goTo = useCallback(
    ({ sheet, startRow, endRow, startLine, endLine, found }: DocumentPlace) => {
      const all = names.split("\n");
      const tab = sheet === undefined ? 0 : all.indexOf(sheet);
      // a CSV is found as a text, by its lines
      const rowOf = (line?: number) => line && rows && rowOfLine(rows, line);
      const [first, last] = startRow ? [startRow, endRow] : [rowOf(startLine), rowOf(endLine)];
      if (tab < 0 || (sheet === undefined && !first)) return;
      show.current(tab);
      // shown, and marked, by the engine once it drew the sheet
      if (!first) return;
      const at = `'${all[tab]?.replaceAll("'", "''")}'!`;
      const its = found && foundCells(book, sheet, [first, last ?? first], found);
      cells.current?.toggleAttribute("data-found", !!its?.length);
      if (its?.length) highlight.current(its.map((cell) => at + cell));
      else highlight.current(`${at}${first}:${last ?? first}`);
      marked.current?.();
      marked.current = cells.current
        ? untilMovedOn(cells.current, () => unmark.current())
        : undefined;
    },
    [names, rows, book, cells],
  );
  useDocument(surfaceId, { tools, outline, goTo: names ? goTo : undefined });
  return null;
}

/** The workbook's sheets, in its order; a workbook of one sheet needs no tabs. */
function SheetTabs() {
  const { tabs, activeTabIndex, setActiveTabIndex } = useXlsxViewer();
  if (tabs.length < 2) return null;
  return (
    <Tabs value={String(activeTabIndex)} onValueChange={(i) => setActiveTabIndex(Number(i))}>
      <TabsList className="flex w-full justify-start overflow-x-auto rounded-none border-t">
        {tabs.map((tab, i) => (
          <TabsTrigger key={tab.id} value={String(i)} className="shrink-0">
            {tab.name}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
