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
  headingEntries,
  type SelectionPlace,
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
  Asked,
  contextMenu,
  isRefused,
  LinkDialog,
  NotSaved,
  PictureField,
  useEditing,
  useEditingTools,
  useSavedTool,
} from "./editing.js";
import {
  Failed,
  Frame,
  isZoom,
  Loading,
  type OfficeFile,
  THUMBNAIL,
  Thumbnails,
  type Translate,
  tell,
  useAsked,
  useDark,
  useFile,
  useViewTools,
  type Zoom,
} from "./frame.js";
import { headingsOf, sectionStart } from "./headings.js";
import { leaving, useLastKey } from "./leave.js";

export default function DocumentViewer(props: ComponentProps) {
  const { reading, t } = useFile(props);
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (reading.status === "loading") return <Loading t={t} />;
  return <Document surfaceId={props.surfaceId} file={reading.file} t={t} />;
}

const PAGE = '[data-docx-page-wrapper="true"]';

const NODE = "data-docx-paragraph-node-index";
/** Shows the paragraph `node` at the top. Only the pages in sight are mounted: from where it should
 * be, a view's height at a time towards it until its page is there. */
function showParagraph(scroller: HTMLElement, node: number, count: number) {
  const step = (left: number) => {
    const element = scroller.querySelector(`[${NODE}="${node}"]`);
    if (element)
      return scroller.scrollBy({
        top: element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16,
      });
    if (!left) return;
    const mounted = [...scroller.querySelectorAll(`[${NODE}]`)].map((e) =>
      Number(e.getAttribute(NODE)),
    );
    if (mounted.length)
      scroller.scrollBy({
        top: (Math.min(...mounted) > node ? -0.8 : 0.8) * scroller.clientHeight,
      });
    requestAnimationFrame(() => requestAnimationFrame(() => step(left - 1)));
  };
  if (!scroller.querySelector(`[${NODE}="${node}"]`))
    scroller.scrollTo({ top: (scroller.scrollHeight * node) / Math.max(1, count) });
  requestAnimationFrame(() => requestAnimationFrame(() => step(40)));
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

/** Whether `element` is in sight, its tab in front; undefined until it is known. */
function useShown(element: HTMLElement | null): boolean | undefined {
  const [shown, setShown] = useState<boolean>();
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((seen) => setShown(seen.at(-1)?.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return shown;
}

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
    }),
    [headings, active, state, scroller, nodes, ask],
  );
  const goTo = useCallback(
    ({ section }: DocumentPlace) => {
      if (section === undefined || !scroller) return;
      ask(undefined);
      const start = sectionStart(nodes, section);
      if (start === "start") scroller.scrollTo({ top: 0 });
      else if (start === "end") scroller.scrollTo({ top: scroller.scrollHeight });
      else if (start !== undefined) showParagraph(scroller, start, nodes.length);
    },
    [nodes, scroller, ask],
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
          {(i) => {
            const p = thumbnails[i];
            return p ? (
              <canvas
                ref={p.canvasRef}
                width={p.pixelWidthPx}
                height={p.pixelHeightPx}
                style={{ width: p.widthPx, height: p.heightPx }}
              />
            ) : null;
          }}
        </Thumbnails>
      ) : null}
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

/** Where the text of the page `paragraph` is on starts, the numbers of its lists and its tables
 * included: what is before it is the margin. */
function textStart(paragraph: Element): number {
  const page = paragraph.closest(PAGE) ?? paragraph;
  const lefts = [
    paragraph,
    ...page.querySelectorAll(`[${NODE}], [data-docx-numbering-label], table`),
  ]
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width)
    .map((r) => r.left);
  return Math.min(...lefts);
}

/** Where the paragraph with the cursor is, for its tools. */
function useParagraphPlace(scroller: HTMLElement | null, nodes: unknown, layout: string) {
  const [at, setAt] = useState<{ paragraph: Element; field: HTMLElement | null }>();
  useEffect(() => {
    if (!scroller) return setAt(undefined);
    const moved = () => {
      const { anchorNode: node } = document.getSelection() ?? {};
      if (!node || !scroller.contains(node)) return;
      const element = node instanceof Element ? node : node.parentElement;
      const paragraph = element?.closest(`[${NODE}], [data-docx-paragraph-host]`);
      const active = document.activeElement as HTMLElement | null;
      // a tool used by keyboard has the focus while the text changes
      const tool = active?.closest("[data-selection-tools]");
      if (paragraph)
        setAt((was) => {
          const field = tool ? (was?.field ?? null) : active;
          return was?.paragraph === paragraph && was.field === field ? was : { paragraph, field };
        });
    };
    document.addEventListener("selectionchange", moved);
    return () => document.removeEventListener("selectionchange", moved);
  }, [scroller]);
  // told again as the document or the pages' layout changes: the paragraph may be taller, drawn anew
  // or elsewhere
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  return useMemo<SelectionPlace | undefined>(() => {
    if (!scroller || !at) return undefined;
    const node = at.paragraph.getAttribute(NODE);
    return {
      kind: "text",
      within: scroller,
      rect() {
        // the engine draws a paragraph anew as it changes
        const drawn = at.paragraph.isConnected
          ? at.paragraph
          : node === null
            ? null
            : scroller.querySelector(`[${NODE}="${node}"]`);
        if (!drawn) return undefined;
        const { top, right, bottom } = drawn.getBoundingClientRect();
        const left = textStart(drawn);
        return new DOMRect(left, top, right - left, bottom - top);
      },
      focus: () => at.field?.focus(),
    };
  }, [scroller, at, nodes, layout]);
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
