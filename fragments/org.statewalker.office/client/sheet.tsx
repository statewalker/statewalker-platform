// Excel workbooks, and CSV tables made into one (csv.ts), read-only, on Extend's engine
// (@extend-ai/react-xlsx): its grid with formulas' values, charts, images and the sheets' tabs.

import {
  useXlsxViewer,
  useXlsxViewerZoom,
  XlsxViewer,
  XlsxViewerProvider,
} from "@extend-ai/react-xlsx";
import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { useDocument, useViewState } from "@statewalker/core.shell.browser";
import { Tabs, TabsList, TabsTrigger } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { decodeText, parseCsv, rowOfLine, workbookOf } from "./csv.js";
import {
  Failed,
  Frame,
  Loading,
  type OfficeFile,
  type Translate,
  useDark,
  useFile,
  ZoomControl,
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
        bar={<SheetZoom surfaceId={surfaceId} t={t} />}
        foot={<SheetTabs />}
      >
        <SheetOutline surfaceId={surfaceId} rows={book.rows} />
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
      </Frame>
    </XlsxViewerProvider>
  );
}

function SheetZoom({ surfaceId, t }: { surfaceId: string; t: Translate }) {
  const { zoomScale, setZoomScale } = useXlsxViewerZoom();
  const { tabs } = useXlsxViewer();
  const [kept, keep] = useViewState(surfaceId, "zoom", 0);
  const read = tabs.length > 0;
  const wanted = useRef(kept);
  const set = useRef(setZoomScale);
  set.current = setZoomScale;
  // the zoom it was left at, once the engine read the workbook
  useEffect(() => {
    if (!read || !wanted.current) return;
    set.current(wanted.current);
    wanted.current = 0;
  }, [read]);
  return (
    <ZoomControl
      t={t}
      zoom={zoomScale}
      percent={zoomScale}
      onZoom={(zoom) => {
        if (typeof zoom !== "number") return;
        setZoomScale(zoom);
        keep(zoom);
      }}
    />
  );
}

/** What the page knows of a workbook: its Outline, which lists its sheets, and how to go to rows of
 * one. */
function SheetOutline({ surfaceId, rows }: { surfaceId: string; rows?: string[][] }) {
  const { tabs, activeTabIndex, setActiveTabIndex, highlightRanges } = useXlsxViewer();
  const names = tabs.map((tab) => tab.name).join("\n");
  // the engine gives new functions as it draws: the last one is called
  const show = useRef(setActiveTabIndex);
  show.current = setActiveTabIndex;
  const highlight = useRef(highlightRanges);
  highlight.current = highlightRanges;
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
    ({ sheet, startRow, endRow, startLine, endLine }: DocumentPlace) => {
      const all = names.split("\n");
      const tab = sheet === undefined ? 0 : all.indexOf(sheet);
      // a CSV is found as a text, by its lines
      const rowOf = (line?: number) => line && rows && rowOfLine(rows, line);
      const [first, last] = startRow ? [startRow, endRow] : [rowOf(startLine), rowOf(endLine)];
      if (tab < 0 || (sheet === undefined && !first)) return;
      show.current(tab);
      // shown, and marked, by the engine once it drew the sheet
      if (first)
        highlight.current(`'${all[tab]?.replaceAll("'", "''")}'!${first}:${last ?? first}`);
    },
    [names, rows],
  );
  useDocument(surfaceId, { outline, goTo: names ? goTo : undefined });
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
