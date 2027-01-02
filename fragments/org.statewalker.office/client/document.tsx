// Word documents (and OpenDocument texts, read-only) on Extend's engine (@extend-ai/react-docx): it
// lays the document out in pages, shows its comments and tracked changes beside them, and lets
// whoever may write the file edit it (editing.tsx).

import {
  type DocxCommentCardRenderProps,
  DocxEditorViewer,
  type DocxTrackedChangeCardRenderProps,
  useDocxComments,
  useDocxEditor,
  useDocxPageThumbnails,
  useDocxTrackChanges,
} from "@extend-ai/react-docx";
import {
  type DocumentPlace,
  type EditorTool,
  FoundMarks,
  foundInParts,
  headingEntries,
  rangeBetween,
} from "@statewalker/core.sdk/client";
import { useDocument, useViewState } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  contextMenu,
  isRefused,
  LinkDialog,
  PictureField,
  useEditing,
  useEditingTools,
} from "./editing.js";
import {
  Failed,
  Frame,
  isZoom,
  Loading,
  type OfficeFile,
  sizesIn,
  THUMBNAIL,
  Thumbnails,
  type Translate,
  tell,
  useAsked,
  useDark,
  useFile,
  useOutlinePages,
  useViewTools,
  type Zoom,
} from "./frame.js";
import { headingsOf, type Nodes, sectionEnd, sectionStart, textOf } from "./headings.js";
import { leaving, useLastKey } from "./leave.js";
import { type Drawn, useParagraphPlace } from "./paragraph.js";
import { Asked, NotSaved, useSavedTool, useShown } from "./saving.js";

export default function DocumentViewer(props: ComponentProps) {
  const { reading, t } = useFile(props);
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (reading.status === "loading") return <Loading t={t} />;
  return <Document surfaceId={props.surfaceId} file={reading.file} t={t} />;
}

const PAGE = '[data-docx-page-wrapper="true"]';

const NODE = "data-docx-paragraph-node-index";
const DRAWN: Drawn = {
  page: PAGE,
  paragraph: `[${NODE}], [data-docx-paragraph-host]`,
  text: `[${NODE}], [data-docx-numbering-label], table`,
  id: NODE,
};
const TABLE = "data-docx-table-index";
/** What is drawn of the body's parts: its paragraphs, and its tables (their rows and cells have the
 * table's index too). */
const PARTS = `[${NODE}], [${TABLE}]:not([data-docx-row-index])`;
const partOf = (e: Element) => Number(e.getAttribute(NODE) ?? e.getAttribute(TABLE));

/** Shows the paragraph or the table `node` at the top. Only the pages in sight are mounted: from where it should
 * be, a view's height at a time towards it until its page is there. */
function showParagraph(
  scroller: HTMLElement,
  node: number,
  count: number,
  /** Called once it is shown. */
  then?: () => void,
) {
  const parts = () => [...scroller.querySelectorAll(PARTS)];
  const step = (left: number) => {
    const element = parts().find((e) => partOf(e) === node);
    if (element) {
      scroller.scrollBy({
        top: element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16,
      });
      return then?.();
    }
    if (!left) return;
    const mounted = parts().map(partOf);
    if (mounted.length)
      scroller.scrollBy({
        top: (Math.min(...mounted) > node ? -0.8 : 0.8) * scroller.clientHeight,
      });
    requestAnimationFrame(() => requestAnimationFrame(() => step(left - 1)));
  };
  if (!parts().some((e) => partOf(e) === node))
    scroller.scrollTo({ top: (scroller.scrollHeight * node) / Math.max(1, count) });
  requestAnimationFrame(() => requestAnimationFrame(() => step(40)));
}

/** The part to go to for the one `at`: a paragraph itself, for a table the last paragraph before it,
 * or the table where there is none. */
function paragraphBy(nodes: Nodes, at: number): number {
  for (let i = at; i >= 0; i--) if (nodes[i]?.type === "paragraph") return i;
  return at;
}

/** Typing after a click in a paragraph the engine does not let change does nothing: it is told. */
function useFixedParagraph(t: Translate) {
  const clicked = useRef<Element | null>(null);
  return {
    clicked(target: EventTarget) {
      clicked.current = (target as Element).closest("[data-docx-paragraph-host]");
    },
    typed({ key, target, ctrlKey, metaKey, altKey }: KeyboardEvent) {
      if (key.length !== 1 || ctrlKey || metaKey || altKey) return;
      if ((target as Element).closest("input, textarea, select, [contenteditable='true']")) return;
      // one that goes on on the next page changes only once it was clicked in, so it is asked now
      if (clicked.current?.getAttribute("contenteditable") !== "false") return;
      clicked.current = null;
      tell("info", t("edit.fixedParagraph"));
    },
  };
}

type Thumb = ReturnType<typeof useDocxPageThumbnails>["thumbnails"][number];
const PageThumbnail = ({ of }: { of: Thumb | undefined }) =>
  of ? (
    <canvas
      ref={of.canvasRef}
      width={of.pixelWidthPx}
      height={of.pixelHeightPx}
      style={{ width: of.widthPx, height: of.heightPx }}
    />
  ) : null;

function Document({ surfaceId, file, t }: { surfaceId: string; file: OfficeFile; t: Translate }) {
  const dark = useDark();
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  /** The first paragraph in sight. */
  const [top, setTop] = useState(0);
  const { asked, ask, moves } = useAsked<number>();
  const [keys] = useState(leaving);
  const lastKey = useLastKey();
  const [zoom, setZoom] = useViewState<Zoom>(surfaceId, "zoom", "automatic", isZoom);
  const [percent, setPercent] = useState(100);
  const [strip, setStrip] = useViewState(surfaceId, "strip", false);
  const [inSight, setInSight] = useState<number[]>([]);
  const editor = useDocxEditor({ initialFileName: file.name });
  const { importDocxFile, setDocumentTheme } = editor;
  const comments = useDocxComments(editor);
  const changes = useDocxTrackChanges(editor);
  const { thumbnails } = useDocxPageThumbnails(editor, {
    maxWidthPx: THUMBNAIL.width,
    maxHeightPx: THUMBNAIL.height,
    pixelRatio: 2,
    renderWindow: { visiblePageIndexes: inSight },
  });

  // each canvas has a thumbnail of its own: the engine paints one of a page
  const [listedInSight, setListedInSight] = useState<readonly number[]>([]);
  const { thumbnails: listed } = useDocxPageThumbnails(editor, {
    maxWidthPx: THUMBNAIL.width,
    maxHeightPx: THUMBNAIL.height,
    pixelRatio: 2,
    renderWindow: { visiblePageIndexes: listedInSight },
    disabled: !listedInSight.length,
  });

  const editing = useEditing(editor, file, t, useShown(scroller));
  const { opened, editable, onImported } = editing;
  const fixed = useFixedParagraph(t);
  const picture = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const editingTools = useEditingTools(editor, editing, t, {
    link: () => setLinking(true),
    picture: () => picture.current?.click(),
  });

  // the engine holds one document and reads one file at a time: a newer file waits its turn
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!opened) return;
    let live = true;
    queue.current = queue.current.then(async () => {
      if (!live) return;
      try {
        await importDocxFile(new File([opened.bytes], file.name));
        onImported(opened);
        if (live) setState("shown");
      } catch {
        if (live) setState("failed");
      }
    });
    return () => {
      live = false;
    };
  }, [opened, file.name, importDocxFile, onImported]);
  const refused = isRefused(editor);

  useEffect(() => setDocumentTheme(dark ? "dark" : "light"), [dark, setDocumentTheme]);

  // the page being read: the one across the middle of the view
  useEffect(() => {
    if (!scroller) return;
    let frame = 0;
    const read = () => {
      const box = scroller.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      for (const element of scroller.querySelectorAll<HTMLElement>(PAGE)) {
        const { top, bottom } = element.getBoundingClientRect();
        if (top <= middle && bottom >= middle) setPage(Number(element.dataset.index) + 1);
      }
      for (const element of scroller.querySelectorAll<HTMLElement>(`[${NODE}]`))
        if (element.getBoundingClientRect().bottom > box.top + 24)
          return setTop(Number(element.getAttribute(NODE)));
    };
    const scrolled = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    scroller.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", scrolled);
    };
  }, [scroller]);

  const go = useCallback(
    (to: number) => {
      if (!scroller) return;
      ask(undefined);
      setPage(to);
      const find = () => scroller.querySelector<HTMLElement>(`${PAGE}[data-index="${to - 1}"]`);
      const reveal = (element: HTMLElement) =>
        scroller.scrollBy({
          top: element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16,
        });
      const element = find();
      if (element) return reveal(element);
      // a page far away is not mounted: near it first, by the height of the pages, then on it
      scroller.scrollTo({ top: (scroller.scrollHeight * (to - 1)) / Math.max(1, count) });
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const mounted = find();
          if (mounted) reveal(mounted);
        }),
      );
    },
    [scroller, count, ask],
  );

  const shape = state === "shown" ? listed.map((p) => `${p.widthPx}x${p.heightPx}`).join() : "";
  const sizes = useMemo(() => sizesIn(shape), [shape]);
  const {
    pages,
    drawn: shown,
    inSight: wanted,
  } = useOutlinePages({
    t,
    of: "page",
    sizes,
    active: page,
    onGo: go,
    render: (i) => <PageThumbnail of={listed[i]} />,
  });
  useEffect(() => setListedInSight(wanted), [wanted]);

  const { nodes } = editor.model;
  const headings = useMemo(() => {
    const found = headingsOf(nodes);
    return { found, ...headingEntries(found) };
  }, [nodes]);
  const active = headings.ids[headings.found.findLastIndex((h) => h.node <= (asked ?? top))];
  const outline = useMemo(
    () => ({
      entries: state === "shown" ? headings.entries : [],
      active,
      go(id: string) {
        const heading = headings.found[headings.ids.indexOf(id)];
        if (!heading || !scroller) return;
        ask(heading.node);
        showParagraph(scroller, heading.node, nodes.length);
      },
      pages,
    }),
    [headings, active, state, scroller, nodes, ask, pages],
  );
  const marks = useMemo(() => scroller && new FoundMarks(scroller), [scroller]);
  useEffect(() => () => marks?.clear(), [marks]);
  const goTo = useCallback(
    ({ section, found }: DocumentPlace) => {
      if (section === undefined || !scroller) return;
      ask(undefined);
      marks?.clear();
      const start = sectionStart(nodes, section);
      if (found && start !== undefined && start !== "end") {
        const first = start === "start" ? 0 : start;
        const end = sectionEnd(nodes, start);
        const { matches, nearest } = foundInParts(nodes.slice(first, end).map(textOf), found);
        const match = matches[nearest];
        if (match) {
          // only the pages in sight are drawn: first to the match's own, where the marks then are
          const drawn = (from: number) =>
            [...scroller.querySelectorAll(PARTS)].find((e) => partOf(e) >= from);
          return showParagraph(scroller, paragraphBy(nodes, first + match.part), nodes.length, () =>
            marks?.show(found, () => {
              const start = drawn(first);
              // scrolled to pages above it: nothing of theirs
              return start ? rangeBetween(scroller, start, drawn(end)) : document.createRange();
            }),
          );
        }
      }
      if (start === "start") scroller.scrollTo({ top: 0 });
      else if (start === "end") scroller.scrollTo({ top: scroller.scrollHeight });
      else if (start !== undefined) showParagraph(scroller, start, nodes.length);
    },
    [nodes, scroller, ask, marks],
  );
  const viewing = useViewTools(t, {
    strip: { on: strip, onChange: setStrip },
    pages: { of: "page", page, count: state === "shown" ? count : 0, onGo: go },
    zoom: { zoom, percent, fits: true, onZoom: setZoom },
  });
  const beside = useBesideTools(t, comments, changes);
  const saved = useSavedTool(editing, t);
  const tools = useMemo(
    () => [...editingTools, ...viewing, ...beside, ...saved],
    [editingTools, viewing, beside, saved],
  );
  const selection = useParagraphPlace(
    editable ? scroller : null,
    DRAWN,
    nodes,
    `${percent} ${comments.showComments} ${changes.showTrackedChanges}`,
  );
  useDocument(surfaceId, {
    outline,
    tools,
    goTo: state === "shown" && scroller ? goTo : undefined,
    selection,
  });
  const live = useRef(editor);
  live.current = editor;
  const menu = useMemo(() => contextMenu(t, live), [t]);

  const virtualization = useMemo(
    () => ({ enabled: true, overscan: 1, scrollElement: scroller }),
    [scroller],
  );
  if (state === "failed" || refused) return <Failed>{t("viewer.unreadable")}</Failed>;
  const ready = state === "shown";
  return (
    <Frame
      surfaceId={surfaceId}
      t={t}
      uri={file.uri}
      top={<Asked editing={editing} t={t} />}
      foot={<NotSaved editing={editing} t={t} />}
    >
      {strip && ready ? (
        <Thumbnails
          label={t("viewer.thumbnails")}
          item={t("viewer.page")}
          heights={thumbnails.map((p) => p.heightPx)}
          active={page}
          onWindow={setInSight}
          onGo={go}
        >
          {(i) => <PageThumbnail of={thumbnails[i]} />}
        </Thumbnails>
      ) : null}
      {shown}
      {editable ? <PictureField field={picture} editor={editor} /> : null}
      {linking ? <LinkDialog t={t} editor={editor} onClose={() => setLinking(false)} /> : null}
      <div
        ref={setScroller}
        className="min-w-0 flex-1 overflow-auto bg-muted/40"
        {...moves}
        // on the way down: the engine's text field lets neither keys nor input out
        onBeforeInputCapture={editing.onTyped}
        onInputCapture={editing.onTyped}
        onFocusCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) keys.came(lastKey.current === "Tab");
        }}
        onClickCapture={(e) => fixed.clicked(e.target)}
        onKeyDownCapture={(e) => {
          moves.onKeyDownCapture();
          if (editable) fixed.typed(e);
          if (keys.key(e, e.currentTarget)) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          // the page leaves the keys of a text typed in to its editor, and the engine has none for this
          if (!editable || !(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "s")
            return;
          e.preventDefault();
          void editing.save();
        }}
      >
        {ready ? (
          <DocxEditorViewer
            editor={editor}
            mode={editable ? "edit" : "read-only"}
            renderContextMenu={menu}
            zoom={zoom}
            onZoomChange={(z) => setPercent(z.resolvedZoom)}
            onPageCountChange={setCount}
            pageGapBackgroundColor="transparent"
            pageVirtualization={virtualization}
            showComments={comments.showComments}
            showTrackedChanges={changes.showTrackedChanges}
            renderCommentCard={commentCard}
            renderTrackedChangeCard={changeCard}
          />
        ) : (
          <Loading t={t} />
        )}
      </div>
    </Frame>
  );
}

/** What is shown beside the pages, when the document has some, as switches. */
function useBesideTools(
  t: Translate,
  { comments, showComments, setShowComments }: ReturnType<typeof useDocxComments>,
  {
    trackedChanges,
    showTrackedChanges,
    setShowTrackedChanges,
  }: ReturnType<typeof useDocxTrackChanges>,
): readonly EditorTool[] {
  const [some, changed] = [comments.length > 0, trackedChanges.length > 0];
  const set = useRef({ setShowComments, setShowTrackedChanges });
  set.current = { setShowComments, setShowTrackedChanges };
  return useMemo(() => {
    const entry = { group: "beside", menu: "view" };
    return [
      ...(some
        ? [
            {
              ...entry,
              id: "comments",
              label: t("viewer.comments"),
              icon: "message-square",
              pressed: showComments,
              run: () => set.current.setShowComments(!showComments),
            },
          ]
        : []),
      ...(changed
        ? [
            {
              ...entry,
              id: "changes",
              label: t("viewer.changes"),
              icon: "file-diff",
              pressed: showTrackedChanges,
              run: () => set.current.setShowTrackedChanges(!showTrackedChanges),
            },
          ]
        : []),
    ];
  }, [t, some, changed, showComments, showTrackedChanges]);
}

// The cards beside the page. The engine's own have buttons (Resolve, Accept, Reject) for what a save
// does not write (word-file.ts keeps the file's own comments and changes): these have none.

function Card(p: {
  style: CSSProperties;
  color: string;
  author?: string;
  date?: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{ ...p.style, borderInlineStartColor: p.color }}
      className="rounded-sm border border-s-2 bg-background p-2 text-xs text-foreground"
    >
      <div className="flex justify-between gap-2">
        <span className="font-medium">{p.author}</span>
        <span className="text-muted-foreground">{p.date}</span>
      </div>
      <div className="mt-1 line-clamp-6 break-words">{p.children}</div>
    </div>
  );
}

const commentCard = (c: DocxCommentCardRenderProps) => (
  <Card style={c.style} color={c.accentColor} author={c.comment.author} date={c.formattedDate}>
    {c.snippet}
  </Card>
);

const changeCard = (c: DocxTrackedChangeCardRenderProps) => (
  <Card style={c.style} color={c.accentColor} author={c.change.author} date={c.formattedDate}>
    <span className={c.change.kind === "deletion" ? "line-through" : undefined}>{c.snippet}</span>
  </Card>
);
