// Word documents in DOCX Editor (docx-editor.dev, its free packages alone), the second editor of them:
// it types fast in long documents, and edits headers, footers, footnotes and the page setup, which
// the Document Viewer (document.tsx) does not. It is offered under "Open with"; that one stays what
// opens a document. Its tools are the page's (docx-tools.tsx), and it is saved as that one is
// (saving.tsx). What it cannot show, tracked changes and comments, is said, and the document only
// read.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import { packagedFonts } from "@docx-editor.dev/fonts";
import {
  DocxEditor,
  LocaleProvider,
  useDocumentOutline,
  useDocumentSearch,
  useEditorEvent,
  useEditorState,
  useFonts,
} from "@docx-editor.dev/react";
import { type DocumentPlace, headingEntries, untilMovedOn } from "@statewalker/core.sdk/client";
import { useDocument, useViewState } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import { headingAt } from "@statewalker/system.files/addresses";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type ComponentProps as PropsOf,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ID } from "../src/api.js";
import { AddressDialog, PictureChoice } from "./dialogs.js";
import { markFound } from "./docx-found.js";
import { useDocxPages } from "./docx-pages.js";
import { PageSetupDialog } from "./docx-panels.js";
import { act, afterSelection, DocxMenu, useDocxTools } from "./docx-tools.js";
import { loadStyles } from "./engine-styles.js";
import { FindBar } from "./find-bar.js";
import {
  currentPage,
  Failed,
  Frame,
  isZoom,
  Loading,
  notify,
  type OfficeFile,
  type Translate,
  tell,
  useAsked,
  useDark,
  useFile,
  usePages,
  useViewTools,
  type Zoom,
} from "./frame.js";
import { leaving, useLastKey } from "./leave.js";
import { type Drawn, useParagraphPlace } from "./paragraph.js";
import { reviewed } from "./reviewed.js";
import { Asked, type Editing, NotSaved, useSavedTool, useSaving, useShown } from "./saving.js";

const STYLES = new URL("@docx-editor.dev/core/styles/editor.css", import.meta.url).href;

type Texts = PropsOf<typeof LocaleProvider>["i18n"];
/** The texts of the few dialogs that are the engine's own. */
const TEXTS: Readonly<Record<string, () => Promise<{ default: unknown }>>> = {
  de: () => import("@docx-editor.dev/i18n/de"),
  fr: () => import("@docx-editor.dev/i18n/fr"),
  ru: () => import("@docx-editor.dev/i18n/ru"),
};

const DRAWN: Drawn = {
  page: ".docx-page",
  // its lines and words name the paragraph too
  paragraph: ".docx-paragraph-fragment",
  text: ".docx-paragraph-fragment, .docx-page-content",
  id: "data-paragraph-id",
};

/** What the engine draws over the text by itself: nothing, nor the handles of its tables (their
 * classes, below). Its tools are the page's. */
const POPUPS = {
  hyperlink: false,
  contextMenu: false,
  tableMenu: false,
  contentControl: false,
  notesContextMenu: false,
  notePreview: false,
} as const;

export default function DocxDocument(props: ComponentProps) {
  const { reading, t } = useFile(props);
  const locale = t("viewer.locale");
  const [ready, setReady] = useState<{ texts?: Texts }>();
  useEffect(() => {
    let live = true;
    void Promise.all([TEXTS[locale]?.().catch(() => undefined), loadStyles(STYLES)]).then(
      ([texts]) => live && setReady({ texts: texts?.default as Texts }),
    );
    return () => {
      live = false;
    };
  }, [locale]);
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (reading.status === "loading" || !ready) return <Loading t={t} />;
  return (
    <LocaleProvider i18n={ready.texts}>
      <Opened surfaceId={props.surfaceId} file={reading.file} t={t} />
    </LocaleProvider>
  );
}

function Opened({ surfaceId, file, t }: { surfaceId: string; file: OfficeFile; t: Translate }) {
  const dark = useDark();
  const fonts = useFonts(packagedFonts());
  const editor = useRef<Editor | null>(null);
  /** How many documents the engine has loaded, and the edits made in this one. */
  const [loaded, setLoaded] = useState({ documents: 0, edits: 0 });
  /** The edits at this moment: a save writes these, though more are typed before they are drawn. */
  const edits = useRef(0);
  const hidden = useMemo(() => reviewed(new Uint8Array(file.bytes)), [file.bytes]);
  // what is not shown of a document would not be known to be there: it is only read
  const own = useMemo(() => (hidden ? { ...file, readOnly: true } : file), [file, hidden]);
  const [view, setView] = useState<HTMLElement | null>(null);
  const editing = useSaving(
    {
      id: "docx-editor",
      model: loaded.edits,
      now: () => edits.current,
      canUndo: loaded.edits > 0,
      async edited() {
        if (!editor.current) throw new Error(t("viewer.failed"));
        return editor.current.save();
      },
    },
    own,
    t,
    useShown(view),
  );
  const { opened, editable, onImported } = editing;
  // what the engine was given last: its effect, which gives it, runs before this one
  const given = useRef(opened);
  useEffect(() => {
    given.current = opened;
  }, [opened]);
  const [zoom, setZoom] = useViewState<Zoom>(surfaceId, "zoom", "automatic", isZoom);
  /** What shows a whole page, in percent. */
  const [whole, setWhole] = useState(100);
  const level = zoom === "fit-page" ? whole : zoom;
  const bytes = useMemo(() => opened && new Uint8Array(opened.bytes), [opened]);
  if (!bytes) return <Loading t={t} />;
  return (
    <DocxEditor.Root
      document={bytes}
      fonts={fonts}
      // a font of the person's own computer would give the pages other breaks than others see
      localFonts="off"
      locale={t("viewer.locale")}
      colorMode={dark ? "dark" : "light"}
      mode={editable ? "edit" : "view"}
      popups={POPUPS}
      {...(typeof level === "number"
        ? { zoom: level / 100, zoomMode: { type: "fixed" } }
        : {
            zoomMode: {
              type: "fit",
              fit: "pageWidth",
              // in a narrow view the page is smaller, in a wide one as large as it is
              ...(level === "automatic" ? { maxZoom: 1 } : {}),
            },
          })}
      onReady={(ready) => {
        editor.current = ready;
        edits.current = 0;
        setLoaded(({ documents }) => ({ documents: documents + 1, edits: 0 }));
        if (given.current && !ready.snapshot().openFailure) onImported(given.current);
      }}
      onChange={({ source }) => {
        if (source) return;
        const made = ++edits.current;
        setLoaded((now) => ({ ...now, edits: made }));
      }}
    >
      <Document
        surfaceId={surfaceId}
        file={file}
        t={t}
        editor={loaded.documents ? editor.current : null}
        editing={editing}
        hidden={hidden}
        zoom={zoom}
        setZoom={setZoom}
        setWhole={setWhole}
        view={view}
        setView={setView}
        edits={loaded.edits}
      />
    </DocxEditor.Root>
  );
}

function Document(p: {
  surfaceId: string;
  file: OfficeFile;
  t: Translate;
  editor: Editor | null;
  editing: Editing;
  hidden: boolean;
  zoom: Zoom;
  setZoom(zoom: Zoom): void;
  setWhole(percent: number): void;
  view: HTMLElement | null;
  setView(element: HTMLElement | null): void;
  /** How many edits were made. */
  edits: number;
}) {
  const { surfaceId, file, t, editor, editing, zoom, setZoom, setWhole, view, setView } = p;
  const { editable } = editing;
  const box = useRef<HTMLDivElement>(null);
  const seen = useCallback(
    (element: HTMLDivElement | null) => {
      box.current = element;
      setView(element);
    },
    [setView],
  );
  const picture = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<"link" | "page">();
  const [finding, setFinding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const { asked, ask, moves } = useAsked<string>();
  const [keys] = useState(leaving);
  const lastKey = useLastKey();
  const [page, setPage] = useState(1);
  const [count, percent, failed] = useEditorState(
    (s) => [s.page.total, Math.round(s.zoom * 100), !!(s.parseError || s.openFailure)] as const,
    (a, b) => a.every((value, i) => value === b[i]),
  );

  // the page being read, not the cursor's
  const frame = useRef(0);
  const scrolled = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (editor) setPage(editor.getCurrentPage("viewport"));
    });
  };

  const height = useEditorState(({ pageSetup }) => pageSetup?.pageHeightTwips);
  useEffect(() => {
    const view = box.current;
    if (zoom !== "fit-page" || !view || !height) return;
    const watch = new ResizeObserver(() =>
      // a pixel is 15 of Word's units; some air above and below the page
      setWhole(Math.max(10, Math.floor(((view.clientHeight - 48) * 1500) / height))),
    );
    watch.observe(view);
    return () => watch.disconnect();
  }, [zoom, height, setWhole]);

  // what the document does not let change (a locked control) says so, once in a while
  const told = useRef(0);
  useEditorEvent("refusal", ({ source }) => {
    if (source !== "input" || !editable || Date.now() - told.current < 5000) return;
    told.current = Date.now();
    tell("info", t("edit.refused"));
  });

  const editingTools = useDocxTools(failed ? null : editor, editing, t, {
    link: () => setOpen("link"),
    picture: () => picture.current?.click(),
    pageSetup: () => setOpen("page"),
    find: () => setFinding(true),
  });
  const go = useCallback((to: number) => void editor?.scrollToPage(to), [editor]);
  const viewing = useViewTools(t, {
    pages: { of: "page", page, count, onGo: go },
    zoom: { zoom, percent, fits: true, onZoom: setZoom },
  });
  const saved = useSavedTool(editing, t);
  const tools = useMemo(
    () => [...editingTools, ...viewing, ...saved],
    [editingTools, viewing, saved],
  );

  const { headings, goTo: show } = useDocumentOutline();
  const outline = useMemo(() => {
    const named = headings.filter((h) => h.text.trim());
    const { entries, ids } = headingEntries(
      named.map((h) => ({ level: h.level, label: h.text.trim() })),
    );
    return { named, entries, ids };
  }, [headings]);
  const pages = usePages({
    t,
    of: "page",
    active: page,
    onGo: go,
    ...useDocxPages(editor, count, p.edits),
  });
  const given = useMemo(
    () => ({
      entries: outline.entries,
      active: asked,
      go(id: string) {
        const heading = outline.named[outline.ids.indexOf(id)];
        if (!heading) return;
        ask(id);
        show(heading.blockId);
      },
      pages,
    }),
    [outline, asked, ask, show, pages],
  );
  /** Takes what is marked away, and stops waiting for the reader to move on. */
  const marked = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => marked.current?.(), []);
  const goTo = useCallback(
    ({ section, found }: DocumentPlace) => {
      if (section === undefined || !editor) return;
      marked.current?.();
      marked.current = undefined;
      const at = headingAt(
        section,
        outline.named.map((h) => h.text.trim()),
      );
      const heading = section ? outline.named[at] : undefined;
      if (!section) editor.scrollToPage(1);
      else if (heading) show(heading.blockId);
      else return;
      if (!found || !box.current) return;
      const end = outline.named[section ? at + 1 : 0]?.blockId;
      const clear = markFound(editor, found, heading?.blockId, end);
      const stop = untilMovedOn(box.current, clear);
      marked.current = () => {
        stop();
        clear();
      };
    },
    [editor, outline, show],
  );
  const selection = useParagraphPlace(editable ? view : null, DRAWN, p.edits, `${percent}`);
  useDocument(surfaceId, { outline: given, tools, goTo: editor ? goTo : undefined, selection });

  if (failed) return <Failed>{t("viewer.unreadable")}</Failed>;
  return (
    <Frame
      surfaceId={surfaceId}
      t={t}
      uri={file.uri}
      foot={<NotSaved editing={editing} t={t} />}
      top={
        <>
          {p.hidden ? <Hidden t={t} uri={file.uri} /> : null}
          <Asked editing={editing} t={t} />
          {finding ? (
            <Find
              t={t}
              replaces={editable}
              onClose={() => {
                setFinding(false);
                editor?.focus();
              }}
            />
          ) : null}
        </>
      }
    >
      {editable && editor ? (
        <PictureChoice field={picture} onPicture={(chosen) => insertPicture(editor, chosen)} />
      ) : null}
      {open === "link" && editor ? (
        <LinkOf t={t} editor={editor} onClose={() => setOpen(undefined)} />
      ) : null}
      {open === "page" && editor ? (
        <PageSetupDialog t={t} editor={editor} onClose={() => setOpen(undefined)} />
      ) : null}
      {menu && editor ? (
        <DocxMenu t={t} editor={editor} at={menu} onClose={() => setMenu(undefined)} />
      ) : null}
      <div
        ref={seen}
        className="flex min-w-0 flex-1 flex-col bg-muted/40 [&_.docx-table-column-controls]:hidden! [&_.docx-table-row-controls]:hidden! [&_.docx-table-select-layer]:hidden!"
        onScrollCapture={scrolled}
        {...moves}
        onFocusCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) keys.came(lastKey.current === "Tab");
        }}
        onContextMenuCapture={(e) => {
          if (!editable) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        onKeyDownCapture={(e) => {
          moves.onKeyDownCapture();
          if (keys.key(e, e.currentTarget)) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          // the page leaves the keys of a text typed in to its editor
          if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
          const key = e.key.toLowerCase();
          if (key === "f") setFinding(true);
          else if (key === "s" && editable) void editing.save();
          else if (key === "k" && editable) setOpen("link");
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <DocxEditor.Viewport className="min-h-0 flex-1">
          <DocxEditor.Content />
        </DocxEditor.Viewport>
      </div>
    </Frame>
  );
}

/** The search is the engine's, and is there while it is asked for. */
function Find(props: Omit<Parameters<typeof FindBar>[0], "search">) {
  return <FindBar {...props} search={useDocumentSearch()} />;
}

/** What this editor does not show of the document, and the one that does. */
function Hidden({ t, uri }: { t: Translate; uri: string }) {
  return (
    <Alert className="rounded-none border-x-0 border-t-0">
      <AlertDescription className="flex flex-wrap items-center gap-2">
        <span className="min-w-48 flex-1">{t("edit.hidden")}</span>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void currentPage()
              ?.run("system.files/open-with", { uri, editor: `${ID}/document-viewer` })
              .catch(notify)
          }
        >
          {t("edit.openOther")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** The link on the selected text. */
function LinkOf({ t, editor, onClose }: { t: Translate; editor: Editor; onClose(): void }) {
  // the field takes the page's selection, and the document keeps its own
  const [kept] = useState(() => ({
    range: editor.getSelectionRange(),
    href: editor.query({ type: "hyperlinkAt" })?.href ?? "",
  }));
  return (
    <AddressDialog
      t={t}
      address={kept.href}
      onSet={(href) => {
        if (kept.range) editor.exec({ type: "setSelection", range: kept.range });
        act(editor, href ? { type: "insertHyperlink", href } : { type: "removeHyperlink" });
      }}
      onClose={onClose}
    />
  );
}

/** Puts a picture at the cursor, in its own size, or as wide as the text when it is wider. */
async function insertPicture(editor: Editor, file: File): Promise<void> {
  const image = await createImageBitmap(file);
  const setup = editor.getPageSetup();
  const room = setup
    ? (setup.pageWidthTwips - setup.marginsTwips.left - setup.marginsTwips.right) / 20
    : 450;
  const scale = Math.min(0.75, room / image.width);
  afterSelection(editor);
  const done = await editor.executeImageCommand({
    type: "insertImage",
    data: new Uint8Array(await file.arrayBuffer()),
    mime: file.type as "image/png",
    widthPoints: image.width * scale,
    heightPoints: image.height * scale,
  });
  image.close();
  if (!done.ok) throw new Error(done.reason);
  editor.focus();
}
