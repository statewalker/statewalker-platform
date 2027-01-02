// Presentations in PPTX Editor, EigenPal's free packages (@pptx-editor.dev, Apache 2.0): the slide
// worked on, all of them at its side and its speaker notes below. Of the package only these are
// shown: its commands are the page's tools (pptx-tools.tsx), and it opens nothing over the slide by
// itself. Saving is the page's own (saving.tsx). The engine writes the whole file and keeps the parts
// it doesn't know; a chart it doesn't draw stays in the file, and stands on the slide as a box that
// says so.

import { packagedFonts } from "@docx-editor.dev/fonts";
import type { PptxEditorInstance } from "@pptx-editor.dev/core/editor";
import {
  PptxEditor,
  useDocumentSearch,
  useEditorEvent,
  useEditorState,
  useFonts,
} from "@pptx-editor.dev/react";
import {
  type DocumentPlace,
  type EditorTool,
  FoundMarks,
  type SelectionPlace,
} from "@statewalker/core.sdk/client";
import { useDocument, useNarrow, useViewState } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type ComponentProps as PropsOf,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ID } from "../src/api.js";
import { AddressDialog, PictureChoice } from "./dialogs.js";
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
  useDark,
  useFile,
  usePages,
  useViewTools,
  type Zoom,
} from "./frame.js";
import { withNotesMaster } from "./notes-master.js";
import { usePptxPages } from "./pptx-pages.js";
import { act, PptxMenu, titlesOf, usePptxTools } from "./pptx-tools.js";
import { Asked, type Editing, NotSaved, useSavedTool, useSaving, useShown } from "./saving.js";

const STYLES = new URL("@pptx-editor.dev/core/styles/editor.css", import.meta.url).href;

/** What the engine opens by itself: nothing. */
const POPUPS = {
  hyperlink: false,
  find: false,
  contextMenu: false,
  railContextMenu: false,
} as const;

/** The texts of the engine that are seen here; it has few languages of its own. */
const textsIn = (t: Translate) => ({
  rail: { ariaLabel: t("viewer.thumbnails"), slideLabel: `${t("viewer.slide")} {index}` },
  notes: { title: t("edit.notes"), placeholder: t("slides.addNotes") },
  canvas: {
    ariaLabel: `${t("viewer.slide")} {index} / {total}`,
    placeholderObject: t("slides.thing"),
    prompts: {
      title: t("slides.addTitle"),
      subtitle: t("slides.addSubtitle"),
      text: t("slides.addText"),
    },
  },
  slideshow: {
    ariaLabel: t("edit.present"),
    controls: t("edit.present"),
    previous: t("viewer.previousSlide"),
    next: t("viewer.nextSlide"),
    exit: t("slides.endShow"),
    position: "{current} / {total}",
    end: t("slides.showEnded"),
  },
});

/** The engine's panes as parts of the page, without frames of their own. */
const PANES = String.raw`[&_.pptx-rail]:rounded-none! [&_.pptx-rail]:border-e [&_.pptx-rail]:border-(--doc-border) [&_.pptx-rail]:shadow-none! [&_.pptx-rail\_\_actions]:hidden! [&_.pptx-notes]:m-0! [&_.pptx-notes]:rounded-none! [&_.pptx-notes]:border-t [&_.pptx-notes]:border-(--doc-border) [&_.pptx-notes]:shadow-none! [&_.pptx-notes\_\_head>button]:hidden!`;

/** The pane takes typed notes to the presentation once a click leaves it: this is that click. */
const keepNotes = () => document.dispatchEvent(new PointerEvent("pointerdown"));

/** The slide as it is drawn to be edited. */
const SLIDE = ".pptx-surface__slide";

/** What is drawn of the slide `to`, from 1, among which what was found is marked: nothing while
 * another one is shown. */
export function drawnSlide(view: Element | null, editor: PptxEditorInstance | null, to: number) {
  const range = document.createRange();
  const drawn = view?.querySelector(SLIDE);
  if (drawn && editor?.snapshot().currentSlide === to - 1) range.selectNodeContents(drawn);
  return range;
}

const inNotes = (e: SyntheticEvent) => !!(e.target as Element).closest(".pptx-notes");

/** Where what is selected on the slide stands, for its tools. */
function useSelected(view: HTMLElement | null, editor: PptxEditorInstance | null) {
  // told again as anything moves
  const at = useEditorState((s) =>
    s.selection.kind === "none"
      ? ""
      : `${s.selection.kind} ${s.revision} ${s.zoom} ${s.currentSlide} ${JSON.stringify(s.geometry)}`,
  );
  return useMemo<SelectionPlace | undefined>(() => {
    if (!view || !editor || !at) return undefined;
    return {
      kind: at.startsWith("shapes") ? "shape" : "text",
      within: view.querySelector<HTMLElement>(".pptx-surface") ?? view,
      rect() {
        const boxes = [...view.querySelectorAll(".pptx-surface__outline")].map((e) =>
          e.getBoundingClientRect(),
        );
        if (!boxes.length) return undefined;
        const left = Math.min(...boxes.map((b) => b.left));
        const top = Math.min(...boxes.map((b) => b.top));
        return new DOMRect(
          left,
          top,
          Math.max(...boxes.map((b) => b.right)) - left,
          Math.max(...boxes.map((b) => b.bottom)) - top,
        );
      },
      focus: () => editor.focus(),
    };
  }, [view, editor, at]);
}

/** Whether the slide has something the engine draws only a box of: a chart, a video. */
function useNotDrawn(view: HTMLElement | null, slide: number, edits: unknown): boolean {
  const [found, setFound] = useState(false);
  // looked at again on another slide and after an edit
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      setFound(!!view?.querySelector(`${SLIDE} [data-kind="frame"] > text`)),
    );
    return () => cancelAnimationFrame(frame);
  }, [view, slide, edits]);
  return found;
}

export default function PptxPresentation(props: ComponentProps) {
  const { reading, t } = useFile(props);
  const [ready, setReady] = useState(false);
  useEffect(() => void loadStyles(STYLES).then(() => setReady(true)), []);
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (reading.status === "loading" || !ready) return <Loading t={t} />;
  return <Opened surfaceId={props.surfaceId} file={reading.file} t={t} />;
}

function Opened(p: { surfaceId: string; file: OfficeFile; t: Translate }) {
  const { surfaceId, file, t } = p;
  const dark = useDark();
  const fonts = useFonts(packagedFonts());
  const [editor, setEditor] = useState<PptxEditorInstance | null>(null);
  /** How many presentations the engine has loaded, the edits made in this one, and whether the
   * engine can write it. */
  const [loaded, setLoaded] = useState({ documents: 0, edits: 0, damaged: false });
  /** The edits at this moment: a save writes these, though more are typed before they are drawn. */
  const edits = useRef(0);
  /** A word of the notes is being composed (Chinese, Japanese, Korean). */
  const composing = useRef(false);
  const [view, setView] = useState<HTMLElement | null>(null);
  const editing = useSaving(
    {
      id: "pptx-editor",
      model: loaded.edits,
      now: () => edits.current,
      canUndo: loaded.edits > 0,
      viewOnlyReason: loaded.damaged,
      async edited() {
        // a word being composed would be broken off: it is an edit once it is chosen
        if (!composing.current) keepNotes();
        const bytes = editor?.save();
        if (!bytes) throw new Error(t("viewer.failed"));
        return bytes.buffer;
      },
    },
    file,
    t,
    useShown(view),
  );
  const { opened, editable, onImported } = editing;
  // what the engine was given last: its effect, which gives it, runs before this one
  const given = useRef(opened);
  useEffect(() => {
    given.current = opened;
  }, [opened]);
  const texts = useMemo(() => textsIn(t), [t]);
  const bytes = useMemo(() => opened && withNotesMaster(new Uint8Array(opened.bytes)), [opened]);
  if (!bytes) return <Loading t={t} />;
  return (
    <PptxEditor.Root
      document={bytes}
      fonts={fonts}
      colorMode={dark ? "dark" : "light"}
      locale={texts}
      mode={editable ? "edit" : "view"}
      popups={POPUPS}
      onReady={setEditor}
    >
      <Changes
        edits={edits}
        onChange={setLoaded}
        onLoaded={() => given.current && onImported(given.current)}
      />
      <Presentation
        surfaceId={surfaceId}
        file={file}
        t={t}
        editor={loaded.documents ? editor : null}
        editing={editing}
        composing={composing}
        damaged={loaded.damaged}
        view={view}
        setView={setView}
        edits={loaded}
      />
    </PptxEditor.Root>
  );
}

type Loaded = { documents: number; edits: number; damaged: boolean };
/** Counts what the engine loads, and each edit. */
function Changes(p: {
  edits: RefObject<number>;
  onChange(next: (was: Loaded) => Loaded): void;
  onLoaded(): void;
}) {
  useEditorEvent("change", ({ status, readOnlyReason }, { source }) => {
    const damaged = !!readOnlyReason;
    const edits = source ? 0 : p.edits.current + 1;
    p.edits.current = edits;
    p.onChange((was) =>
      source
        ? { documents: was.documents + (status === "ready" ? 1 : 0), edits, damaged }
        : { ...was, edits, damaged },
    );
    if (source && status === "ready") p.onLoaded();
  });
  return null;
}

function Presentation(p: {
  surfaceId: string;
  file: OfficeFile;
  t: Translate;
  editor: PptxEditorInstance | null;
  editing: Editing;
  composing: RefObject<boolean>;
  damaged: boolean;
  view: HTMLElement | null;
  setView(element: HTMLElement | null): void;
  /** Another one after each edit. */
  edits: unknown;
}) {
  const { surfaceId, file, t, editor, editing } = p;
  const { editable } = editing;
  const picture = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState(false);
  const [finding, setFinding] = useState(false);
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(typing.current), []);
  const save = useRef(editing.save);
  save.current = editing.save;
  const [menu, setMenu] = useState<{ x: number; y: number; slides: boolean }>();
  const [zoom, setZoom] = useViewState<Zoom>(surfaceId, "zoom", "fit-page", isZoom);
  // a phone has no room beside the slide
  const narrow = useNarrow();
  const [strip, setStrip] = useViewState(surfaceId, "strip", !narrow);
  const [notes, setNotes] = useViewState(surfaceId, "notes", !narrow);
  const [slide, count, percent, failed] = useEditorState(
    (s) =>
      [s.currentSlide + 1, s.slides.length, Math.round(s.zoom * 100), !!s.openFailure] as const,
    (a, b) => a.every((value, i) => value === b[i]),
  );
  useEffect(() => editor?.setZoom(typeof zoom === "number" ? zoom / 100 : "fit"), [editor, zoom]);

  // what the engine does not let change says so, once in a while
  const told = useRef(0);
  useEditorEvent("rejection", () => {
    if (!editable || Date.now() - told.current < 5000) return;
    told.current = Date.now();
    tell("info", t("edit.refused"));
  });

  const editingTools = usePptxTools(failed ? null : editor, editing, t, {
    link: () => setLinking(true),
    picture: () => picture.current?.click(),
    find: () => setFinding(true),
  });
  const go = useCallback((to: number) => editor?.goToSlide(to - 1), [editor]);
  const viewing = useViewTools(t, {
    strip: { on: strip, onChange: setStrip },
    pages: { of: "slide", page: slide, count, onGo: go },
    zoom: { zoom, percent, fits: true, onZoom: setZoom },
  });
  const saved = useSavedTool(editing, t);
  const tools = useMemo<readonly EditorTool[]>(
    () => [
      ...editingTools,
      ...viewing,
      {
        id: "notes",
        label: t("edit.notes"),
        group: "strip",
        menu: "view",
        menuOnly: true,
        pressed: notes,
        run: () => setNotes(!notes),
      },
      ...saved,
    ],
    [editingTools, viewing, saved, notes, setNotes, t],
  );
  const marks = useMemo(() => p.view && new FoundMarks(p.view), [p.view]);
  useEffect(() => () => marks?.clear(), [marks]);
  const goTo = useCallback(
    ({ slide: to, found }: DocumentPlace) => {
      if (!to) return;
      go(Math.min(to, count));
      if (to > count) return marks?.clear();
      marks?.show(found, () => drawnSlide(p.view, editor, to));
    },
    [go, count, marks, p.view, editor],
  );
  const selection = useSelected(editable ? p.view : null, editor);
  const pages = usePages({
    t,
    of: "slide",
    active: slide,
    onGo: go,
    ...usePptxPages(editor, p.edits),
  });
  const outline = useMemo(
    () => ({
      // read again after each edit
      entries: (editor && p.edits ? titlesOf(editor) : []).map((title, i) => ({
        id: String(i + 1),
        label: title ? `${i + 1}. ${title}` : String(i + 1),
      })),
      active: String(slide),
      go: (id: string) => go(Number(id)),
      pages,
    }),
    [editor, p.edits, slide, go, pages],
  );
  const notesSoon = () => {
    clearTimeout(typing.current);
    if (!p.composing.current) typing.current = setTimeout(keepNotes, 500);
  };
  const notDrawn = useNotDrawn(p.view, slide, p.edits);
  useDocument(surfaceId, {
    tools,
    outline,
    goTo: count ? goTo : undefined,
    selection,
  });

  if (failed) return <Failed>{t("viewer.unreadable")}</Failed>;
  return (
    <Frame
      surfaceId={surfaceId}
      t={t}
      uri={file.uri}
      foot={<NotSaved editing={editing} t={t} />}
      top={
        <>
          {p.damaged ? (
            <Alert className="rounded-none border-x-0 border-t-0">
              <AlertDescription>{t("edit.damagedSlide")}</AlertDescription>
            </Alert>
          ) : null}
          {notDrawn ? (
            <Alert className="rounded-none border-x-0 border-t-0">
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span className="min-w-48 flex-1">{t("slides.notDrawn")}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void currentPage()
                      ?.run("system.files/open-with", {
                        uri: file.uri,
                        editor: `${ID}/slides-viewer`,
                      })
                      .catch(notify)
                  }
                >
                  {t("slides.openViewer")}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          <Asked editing={editing} t={t} />
          {finding ? (
            <Find
              t={t}
              editor={editor}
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
      {linking && editor ? (
        <AddressDialog
          t={t}
          address={editor.snapshot().format?.link ?? ""}
          onSet={(url) => act(editor, { type: "setLink", url: url ?? null })}
          onClose={() => setLinking(false)}
        />
      ) : null}
      {menu && editor ? (
        <PptxMenu
          t={t}
          editor={editor}
          at={menu}
          slides={menu.slides}
          onClose={() => setMenu(undefined)}
        />
      ) : null}
      <div
        ref={p.setView}
        className={`flex min-w-0 flex-1 bg-muted/40 ${PANES}`}
        onContextMenuCapture={(e) => {
          if (!editable) return;
          e.preventDefault();
          setMenu({
            x: e.clientX,
            y: e.clientY,
            slides: !!(e.target as Element).closest(".pptx-rail"),
          });
        }}
        onInput={(e) => {
          if (!inNotes(e)) return;
          editing.onTyped();
          notesSoon();
        }}
        onCompositionStart={(e) => {
          p.composing.current = inNotes(e);
          clearTimeout(typing.current);
        }}
        onCompositionEnd={(e) => {
          p.composing.current = false;
          if (inNotes(e)) notesSoon();
        }}
        onKeyDownCapture={(e) => {
          // the page leaves the keys of a text typed in to its editor
          if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
          const key = e.key.toLowerCase();
          if (key === "f") setFinding(true);
          else if (key === "s" && editable) {
            keepNotes();
            // the notes count as an edit from the next drawing on
            setTimeout(() => void save.current());
          } else if (key === "k" && editable) setLinking(true);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <PptxEditor.Viewport className="min-h-0 flex-1" label={file.name}>
          <div className="flex size-full min-h-0">
            {strip ? <PptxEditor.SlideRail toggle={false} preset={false} /> : null}
            <div className="flex min-w-0 flex-1 flex-col">
              <PptxEditor.Content className="min-h-0 flex-1" />
              {/* notes typed before the slides are read would be of none */}
              {notes && editor ? <PptxEditor.NotesPane showFormatButtons={false} /> : null}
            </div>
          </div>
          <PptxEditor.Slideshow />
        </PptxEditor.Viewport>
      </div>
    </Frame>
  );
}

/** The search is the engine's, and is there while it is asked for. */
function Find({
  editor,
  ...props
}: Omit<PropsOf<typeof FindBar>, "search"> & { editor: PptxEditorInstance | null }) {
  const search = useDocumentSearch();
  return (
    <FindBar
      {...props}
      search={{
        ...search,
        replace: (replacement) =>
          search.activeMatch &&
          editor?.exec({ type: "replace", match: search.activeMatch, replacement }),
        replaceAll: (replacement) =>
          editor?.exec({ type: "replaceAll", query: search.query, replacement }),
      }}
    />
  );
}

/** Puts a picture on the slide, in its own size, or as large as the slide has room. */
async function insertPicture(editor: PptxEditorInstance, file: File): Promise<void> {
  const image = await createImageBitmap(file);
  act(editor, {
    type: "insertImage",
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: file.type,
    width: image.width,
    height: image.height,
  });
}
