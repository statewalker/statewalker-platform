// Editing a Word document in its viewer: what is unsaved, how it is saved, and the tools.
//
// A save writes the engine's document merged into the file as it was (word-file.ts), after the
// runtime checked that the file is still that one and kept a version of it. A document closed with
// unsaved edits keeps them in this page, and has them again when it is opened again; the browser keeps
// them too (draft-store.ts), for a page that ends before.

import {
  buildDocModel,
  type DocxContextMenuRenderProps,
  type DocxEditorController,
  parseDocx,
  serializeDocx,
} from "@extend-ai/react-docx";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { unsavedEdits } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  PointMenu,
  type PointMenuEntry,
} from "@statewalker/core.ui.view-shadcn";
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { CanEdit, PrepareSave } from "../src/api.js";
import type { LabelKey } from "../src/labels.js";
import { revisionOf } from "../src/revision.js";
import { type Copy, copies } from "./copies.js";
import { draftStore } from "./draft-store.js";
import { currentPage, notify, type OfficeFile, type Translate, tell } from "./frame.js";
import { type Kept, mergeWord, type Unedited } from "./word-file.js";

const bytesOf = (buffer: ArrayBuffer) => new Uint8Array(buffer);
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The file edited, as it was opened, and what the engine writes of it unedited (made when
 * needed). It stays while the document is open, as Undo goes back to it past every save. */
interface Baseline extends Partial<Unedited> {
  own: Uint8Array;
  /** The file as it was last read or written. */
  disk: Uint8Array;
  /** The file this page's last save replaced: still read as the file until the change comes back. */
  before?: Uint8Array;
  /** What the person knows is gone from it. */
  told: Partial<Record<Kept, number>>;
}
const baselineOf = (bytes: Uint8Array): Baseline => ({ own: bytes, disk: bytes, told: {} });
/** Edits no copy of a document has in its engine; `restored`: the browser kept them. */
interface Draft {
  baseline: Baseline;
  edited: ArrayBuffer;
  restored?: boolean;
}
/** Those edits, by the document's URI, until a copy has them loaded, for as long as the page is open. */
const drafts = new Map<string, Promise<Draft>>();

/** What the engine is given to open; `draft`: the edits it holds, and not the file as it is saved. */
export interface Opened {
  bytes: ArrayBuffer;
  draft?: Promise<Draft>;
}
/** The edits on their way from this copy, or to it. Meanwhile nothing is typed in it. */
type Move = { to: "other"; draft: Promise<Draft> } | { to: "here"; draft: Promise<Draft> };
/** The engine tells of a file it can't read by its status, not by a rejection. */
export const isRefused = (editor: DocxEditorController): boolean =>
  /^(Failed to load|Only \.)/.test(editor.status ?? "");

/** The edits are no draft any more: a copy has them, or nobody will. */
function forgetDraft(uri: string, draft: Promise<Draft>): void {
  const other = drafts.get(uri);
  if (other && other !== draft) return;
  drafts.delete(uri);
  hold(uri, false);
}

/** How long a document closed with edits may take to be drawn again before its person is told. */
const REDRAWN_MS = 2000;
/** How long nothing is typed before the browser keeps the edits. */
const PAUSE_MS = 1500;

const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
/** Asks before the page is left while anything is unsaved: `by` holds something, or not. */
const holders = new Set<unknown>();
function hold(by: unknown, unsaved: boolean): void {
  if (unsaved) holders.add(by);
  else holders.delete(by);
  if (holders.size) addEventListener("beforeunload", leaving);
  else removeEventListener("beforeunload", leaving);
}

/** The engine's file of `bytes`, unedited; with `anew`, each paragraph and table written from its
 * model, as the engine does with those it changed, and not as it was read. */
async function exportOf(bytes: Uint8Array, anew = false): Promise<Uint8Array> {
  const parts = await parseDocx(bytes.slice().buffer as ArrayBuffer);
  const model = await buildDocModel(parts);
  if (anew) forgetSource(model);
  try {
    return bytesOf(await serializeDocx(model, parts));
  } catch (e) {
    // it refuses some of its own: a floating shape beside a form field
    if (!forgetPainted(model)) throw e;
    return bytesOf(await serializeDocx(model, parts));
  }
}
/** The engine's file of the document as edited. It refuses one in which the paragraph of a floating
 * shape changed; then the same is written without where that is painted on the screen. */
async function editedOf(
  editor: { current: { editor: DocxEditorController } },
  opened: ArrayBuffer,
) {
  try {
    return await editor.current.editor.getDocxBytes();
  } catch (e) {
    const model = structuredClone(editor.current.editor.model);
    if (!forgetPainted(model)) throw e;
    return serializeDocx(model, await parseDocx(opened.slice(0)));
  }
}
/** Takes out where floating shapes are painted; whether there was any. */
function forgetPainted(of: unknown): boolean {
  if (!of || typeof of !== "object" || ArrayBuffer.isView(of)) return false;
  const node = of as Record<string, unknown>;
  const painted = node.type === "image" && !!node.floating && delete node.paintBounds;
  return Object.values(node).reduce<boolean>((any, inner) => forgetPainted(inner) || any, painted);
}
function forgetSource(of: unknown): void {
  if (!of || typeof of !== "object" || ArrayBuffer.isView(of)) return;
  const node = of as Record<string, unknown>;
  if (node.type === "image") {
    // where it is painted on the screen: the engine refuses to write a floating one with it
    delete node.paintBounds;
    return;
  }
  if (node.type === "paragraph" || node.type === "table")
    for (const key of SOURCES) delete node[key];
  for (const inner of Object.values(node)) forgetSource(inner);
}
/** What a paragraph or a table of the engine's model keeps of the file it was read from. */
const SOURCES = ["sourceXml", "sourceTextPatch", "sourceTextPatches", "sourceRunProvenance"];

type Question =
  | { ask: "conflict"; theirs: Uint8Array }
  | { ask: "lost"; lost: Kept[]; go(): void }
  | { ask: "version"; go(): void }
  /** Another tab of this page holds the edits. */
  | { ask: "elsewhere"; go(): void }
  /** The document is shown as it was left unsaved when the page ended; `file`: as it is saved;
   * `since`: more was changed after that. */
  | { ask: "restored"; file: Uint8Array; since?: boolean };

export interface Editing {
  /** Whether the caller may edit; until it is known, not. */
  editable: boolean;
  unsaved: boolean;
  saving: boolean;
  question?: Question;
  /** Text was typed in the document. */
  onTyped(): void;
  save(): Promise<void>;
  keepMine(): void;
  takeTheirs(): void;
  /** Gives up the edits the browser kept. */
  discard(): void;
  dismiss(): void;
  /** What the engine is to open now: the file, or the edits left unsaved in it. */
  opened?: Opened;
  /** The engine has read `opened`. */
  onImported(opened: Opened): void;
}

/** `shown`: whether the document's tab is in sight, once it is known. */
export function useEditing(
  editor: DocxEditorController,
  file: OfficeFile,
  t: Translate,
  shown?: boolean,
): Editing {
  const { uri, name, readOnly = false } = file;
  const [editable, setEditable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [question, setQuestion] = useState<Question>();
  const [opened, setOpened] = useState<Opened>();
  // the last one the engine has read: it reads one after another, and may be at an earlier one still
  const [imported, onImported] = useState<Opened>();
  /** What the engine's model was read from. */
  const bytesNow = useRef<ArrayBuffer>(new ArrayBuffer(0));
  if (opened) bytesNow.current = opened.bytes;
  const baseline = useRef<Baseline>(baselineOf(new Uint8Array()));

  // the model the file has: any other one is an edit
  const [clean, setClean] = useState<{ of?: Opened; model?: unknown }>({});
  const { model } = editor;
  const loaded = !!opened && imported === opened && !editor.isImporting && !isRefused(editor);
  if (loaded && clean.of !== opened)
    setClean({ of: opened, model: opened.draft ? undefined : model });
  // text being typed joins the model a while later
  const [typed, setTyped] = useState(false);
  const busy = useRef(false);
  const fileNow = useRef(file);
  fileNow.current = file;

  // one document in several tabs: only one of them has edits
  const moves = useRef({ leave: () => {}, take: () => false as boolean });
  const [copy] = useState<Copy>(() => ({
    busy: () => busy.current,
    leave: () => moves.current.leave(),
    take: () => moves.current.take(),
  }));
  const held = useSyncExternalStore(
    copies.subscribe,
    () => !readOnly && copies.heldFrom(uri, copy),
  );
  // known at once where the edits are handed over, and drawn
  const move = useRef<Move>(undefined);
  const [moving, drawMove] = useState<Move>();
  const setMove = useCallback((next: Move | undefined) => {
    move.current = next;
    drawMove(next);
  }, []);
  const own = editable && !held && loaded && clean.of === opened;
  const unsaved = own && (typed || clean.model !== model);

  const now = useRef({ editor, unsaved, opened, loaded });
  now.current = { editor, unsaved, opened, loaded };

  useEffect(() => {
    if (readOnly) return;
    let live = true;
    (currentPage()?.run(CanEdit.id, { uri }) as Promise<{ editable: boolean }> | undefined)
      ?.then((answer) => live && setEditable(answer.editable))
      .catch(notify);
    return () => {
      live = false;
    };
  }, [uri, readOnly]);

  const openOnly = useCallback(
    (bytes: Uint8Array) => {
      setMove(undefined);
      looked.current = true;
      baseline.current = baselineOf(bytes);
      setTyped(false);
      setQuestion(undefined);
      setOpened({ bytes: bytes.slice().buffer as ArrayBuffer });
    },
    [setMove],
  );
  const open = useCallback(
    (bytes: Uint8Array) => {
      if (!readOnly) {
        drafts.delete(uri);
        hold(uri, false);
        void draftStore.forget(uri);
      }
      openOnly(bytes);
    },
    [uri, readOnly, openOnly],
  );

  /** Whether the edits the browser may have were asked for. */
  const looked = useRef(false);

  /** The file as somebody else changed it since it was read or written here. What this page just
   * saved may not have come back yet: that is no change. */
  const changed = useCallback(() => {
    const bytes = bytesOf(fileNow.current.bytes);
    const { disk, before } = baseline.current;
    return equal(bytes, disk) || (before && equal(bytes, before)) ? undefined : bytes;
  }, []);

  /** Goes on with edits that were kept. They stay in `drafts` until the engine has them. */
  const goOn = useCallback(
    (draft: Promise<Draft>) => {
      const coming: Move = { to: "here", draft };
      setMove(coming);
      draft.then(
        ({ baseline: kept, edited, restored }) => {
          if (move.current !== coming) return;
          looked.current = true;
          baseline.current = kept;
          setTyped(false);
          setOpened({ bytes: edited, draft });
          const theirs = changed();
          setQuestion(
            theirs
              ? { ask: "conflict", theirs }
              : // undo does not go back behind them
                restored
                ? { ask: "restored", file: kept.disk }
                : undefined,
          );
        },
        () => {
          // they could not be kept: the copy that had them has them still, or is closed
          if (move.current !== coming) return;
          setMove(undefined);
          if (!now.current.opened) openOnly(bytesOf(fileNow.current.bytes));
        },
      );
    },
    [changed, openOnly, setMove],
  );

  /** Keeps the edits for the copy that goes on with them, in this page and in the browser. */
  const keepEdits = useCallback(() => {
    const kept = { ...baseline.current };
    hold(uri, true);
    const left = editedOf(now, bytesNow.current).then((edited) => ({ baseline: kept, edited }));
    drafts.set(uri, left);
    left.catch((e) => {
      forgetDraft(uri, left);
      notify(e as Error);
    });
    void draftStore.put(uri, async () => {
      // saved since, or given up
      if (drafts.get(uri) !== left) return undefined;
      const { baseline, edited } = await left;
      const { own, disk, told } = baseline;
      return { own, disk, told, edited };
    });
    return left;
  }, [uri]);
  moves.current = {
    // the edits go on in another tab: this one shows the file as it is saved
    leave() {
      clearTimeout(pause.current);
      const { unsaved, opened } = now.current;
      const openSaved = () => openOnly(changed() ?? baseline.current.disk);
      if (unsaved) {
        const draft = keepEdits();
        const going: Move = { to: "other", draft };
        setMove(going);
        draft.then(
          () => move.current === going && openSaved(),
          () => {
            // the engine did not write them: they are here only
            if (move.current !== going) return;
            setMove(undefined);
            copies.keep(uri, copy);
          },
        );
      } else if (move.current?.to === "here") {
        // they were on their way to this one, and are in `drafts` still
        if (opened?.draft === move.current.draft) openSaved();
        else setMove(undefined);
      }
    },
    take() {
      const left = drafts.get(uri);
      if (!left) return false;
      const going = move.current;
      if (going?.to === "other" && going.draft === left) {
        // back before they were gone: they are in this engine still
        forgetDraft(uri, left);
        setMove(undefined);
        const theirs = changed();
        if (theirs) setQuestion({ ask: "conflict", theirs });
      } else goOn(left);
      return true;
    },
  };
  useEffect(() => {
    if (readOnly) return;
    const remove = copies.add(uri, copy);
    return () => {
      // closed with edits: they are kept for when it is opened again
      if (now.current.unsaved) {
        void keepEdits();
        // not when it is only drawn anew (a tab moved): it takes its edits again at once
        setTimeout(() => {
          if (drafts.has(uri)) tell("info", t("edit.draft").replace("{name}", name));
        }, REDRAWN_MS);
      }
      setMove(undefined);
      remove();
    };
    // only when the document is closed, not when a text changes
  }, [uri, readOnly, copy, keepEdits, setMove]);
  useEffect(() => {
    copy.shown = shown;
    if (!readOnly) copies.settle(uri);
  }, [shown, uri, readOnly, copy]);

  // the file, first or changed: opened, unless it is what was just saved, or there are edits
  useEffect(() => {
    let live = true;
    const bytes = bytesOf(file.bytes);
    const elsewhere = () => !readOnly && copies.heldFrom(uri, copy);
    // edits left unsaved are for the editor, and for one tab of it
    const goneOn = () => {
      const left = readOnly || elsewhere() ? undefined : drafts.get(uri);
      if (!left) return false;
      copies.claim(uri, copy);
      goOn(left);
      return true;
    };
    // the engine is writing the edits: the file is opened once it has
    if (move.current?.to === "other") return;
    if (elsewhere()) {
      if (!equal(bytes, baseline.current.disk)) openOnly(bytes);
    } else if (goneOn()) return;
    else if (!looked.current && !readOnly) {
      void (async () => {
        const kept = await draftStore.get(uri);
        // who may only read now sees the file, not what they once typed
        const may =
          kept &&
          ((await currentPage()
            ?.run(CanEdit.id, { uri })
            .catch(() => undefined)) as { editable: boolean } | undefined);
        // another tab's edits may have come here meanwhile
        if (!live || looked.current || move.current) return;
        if (elsewhere()) openOnly(bytes);
        else if (goneOn()) return;
        else if (kept && may?.editable) {
          copies.claim(uri, copy);
          const { own, disk, told, edited } = kept;
          const draft = Promise.resolve({
            baseline: { own, disk, told },
            edited,
            restored: true,
          });
          drafts.set(uri, draft);
          goOn(draft);
        } else if (kept) openOnly(bytes);
        else open(bytes);
      })();
    } else if (equal(bytes, baseline.current.disk))
      // what a tab of this page saved came back: nobody else changed it
      setQuestion((asked) => (asked?.ask === "conflict" ? undefined : asked));
    else if (now.current.unsaved) setQuestion({ ask: "conflict", theirs: bytes });
    else open(bytes);
    return () => {
      live = false;
    };
  }, [file, uri, open, openOnly, goOn, readOnly, copy]);

  // the draft is kept until the engine has its edits: the document may be closed, or left, before
  const taken = unsaved ? opened?.draft : undefined;
  useEffect(() => {
    if (!taken) return;
    forgetDraft(uri, taken);
    if (move.current?.to === "here" && move.current.draft === taken) setMove(undefined);
  }, [taken, uri, setMove]);

  // the browser keeps the edits once nothing is typed for a while, and when the page goes out of sight
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  const keep = useCallback(() => {
    clearTimeout(pause.current);
    void draftStore.put(uri, async () => {
      if (!now.current.unsaved) return undefined;
      const { own, disk, told } = baseline.current;
      return { own, disk, told, edited: await editedOf(now, bytesNow.current) };
    });
  }, [uri]);
  const keepSoon = useCallback(() => {
    clearTimeout(pause.current);
    pause.current = setTimeout(keep, PAUSE_MS);
  }, [keep]);
  // each change of the model is kept
  useEffect(() => {
    if (!unsaved) return;
    keepSoon();
  }, [unsaved, model, keepSoon]);
  useEffect(() => {
    if (!unsaved) return;
    const hidden = () => document.visibilityState === "hidden" && keep();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      clearTimeout(pause.current);
    };
  }, [unsaved, keep]);
  // saved, or taken back: there is nothing to keep
  const clear = own && !unsaved && !moving;
  useEffect(() => {
    // edits that are on their way are another copy's, or were just given to this one
    if (!clear || move.current || drafts.has(uri)) return;
    void draftStore.forget(uri);
    copies.release(uri, copy);
  }, [clear, uri, copy]);
  useEffect(() => {
    if (unsaved) copies.claim(uri, copy);
  }, [unsaved, uri, copy]);

  useEffect(() => {
    const me = {};
    hold(me, unsaved);
    return () => hold(me, false);
  }, [unsaved]);

  /** Whether it was written. `over`: the file that this save replaces, when it is not the one edited (Keep mine);
   * `accepted`: what the person was asked already. */
  const write = useCallback(
    async (options: { over?: Uint8Array; accepted?: readonly Question["ask"][] } = {}) => {
      const page = currentPage();
      if (!page || busy.current || move.current || !now.current.loaded) return false;
      busy.current = true;
      let done = false;
      setSaving(true);
      const asked = (question: Question) => {
        setQuestion(question);
        return false;
      };
      const again = (ask: Question["ask"]) => () =>
        void write({ ...options, accepted: [...(options.accepted ?? []), ask] });
      try {
        const base = baseline.current;
        base.exported ??= await exportOf(base.own);
        base.rewritten ??= await exportOf(base.exported, true);
        const { exported, rewritten } = base;
        setTyped(false);
        const writing = editedOf(now, bytesNow.current);
        // text still being typed joins the model as the export starts
        await new Promise((next) => setTimeout(next));
        const saved = {
          of: now.current.opened,
          model: now.current.editor.model,
        };
        const edited = bytesOf(await writing);
        const { bytes, lost } = mergeWord(base.own, { exported, rewritten }, edited);
        const missing = (Object.keys(lost) as Kept[]).filter(
          (kind) => (lost[kind] ?? 0) > (base.told[kind] ?? 0),
        );
        if (missing.length && !options.accepted?.includes("lost"))
          return asked({ ask: "lost", lost: missing, go: again("lost") });
        const checked = (await page.run(PrepareSave.id, {
          uri,
          rev: revisionOf(options.over ?? base.disk),
        })) as { state: "ready" | "changed"; version?: "kept" | "none" | "failed" };
        if (checked.state === "changed") {
          const theirs = await page.content.read(uri);
          return asked({ ask: "conflict", theirs: theirs ?? new Uint8Array() });
        }
        if (checked.version === "failed" && !options.accepted?.includes("version"))
          return asked({ ask: "version", go: again("version") });
        // known before the file's change comes back, which is then no news
        baseline.current = { ...base, disk: bytes, before: options.over ?? base.disk, told: lost };
        try {
          await page.content.write(uri, bytes);
        } catch (e) {
          baseline.current = base;
          throw e;
        }
        setClean(saved);
        setQuestion(undefined);
        done = true;
      } catch (e) {
        notify(e as Error);
      } finally {
        // not written: what was typed is as unsaved as before
        if (!done) setTyped(true);
        busy.current = false;
        setSaving(false);
        if (!done) copies.settle(uri);
      }
      return done;
    },
    [uri],
  );

  // whoever works on the file (a version of it, a restore) can save them first
  useEffect(
    () => (unsaved ? unsavedEdits.hold(uri, () => write()) : undefined),
    [unsaved, uri, write],
  );

  return {
    // nor while the engine reads another file than it shows, or the edits are on their way
    editable:
      editable && !readOnly && !held && !moving && (loaded || !imported) && !editor.viewOnlyReason,
    unsaved,
    saving,
    question: held
      ? { ask: "elsewhere", go: () => copies.give(uri, copy) }
      : !loaded
        ? undefined
        : question?.ask === "restored" && (typed || editor.canUndo)
          ? { ...question, since: true }
          : question,
    opened,
    onImported,
    onTyped: () => {
      if (move.current || !copies.claim(uri, copy)) return;
      setTyped(true);
      keepSoon();
    },
    save: useCallback(async () => {
      if (now.current.unsaved) await write();
    }, [write]),
    keepMine() {
      if (question?.ask !== "conflict") return;
      setQuestion(undefined);
      void write({ over: question.theirs });
    },
    takeTheirs() {
      if (question?.ask === "conflict") open(question.theirs);
    },
    discard() {
      if (question?.ask === "restored") open(question.file);
    },
    dismiss: () => setQuestion(undefined),
  };
}

// ---- what is asked ---------------------------------------------------------------------------

const LOST: Record<Kept, LabelKey> = {
  comment: "edit.lostComment",
  note: "edit.lostNote",
  field: "edit.lostField",
  bookmark: "edit.lostBookmark",
  control: "edit.lostControl",
  change: "edit.lostChange",
  formula: "edit.lostFormula",
  section: "edit.lostSection",
  break: "edit.lostBreak",
  symbol: "edit.lostSymbol",
  shape: "edit.lostShape",
  picture: "edit.lostPicture",
  object: "edit.lostObject",
  binding: "edit.lostBinding",
  other: "edit.lostOther",
};

/** The question a save waits on, above the document. */
export function Asked({ editing, t }: { editing: Editing; t: Translate }) {
  const { question } = editing;
  if (!question) return null;
  const [text, buttons] =
    question.ask === "restored"
      ? [
          t(question.since ? "edit.restoredSince" : "edit.restored"),
          [
            { label: t("edit.keepRestored"), run: editing.dismiss },
            { label: t(question.since ? "edit.discardAll" : "edit.discard"), run: editing.discard },
          ],
        ]
      : question.ask === "conflict"
        ? [
            t("edit.conflict"),
            [
              { label: t("edit.keepMine"), run: editing.keepMine },
              { label: t("edit.takeTheirs"), run: editing.takeTheirs },
            ],
          ]
        : question.ask === "elsewhere"
          ? [t("edit.elsewhere"), [{ label: t("edit.here"), run: question.go }]]
          : [
              question.ask === "lost"
                ? t("edit.lost").replace(
                    "{what}",
                    question.lost.map((kind) => t(LOST[kind])).join(", "),
                  )
                : t("edit.noVersion"),
              [
                { label: t("edit.saveAnyway"), run: question.go },
                { label: t("edit.cancel"), run: editing.dismiss },
              ],
            ];
  return (
    <Alert className="rounded-none border-x-0 border-t-0">
      <AlertDescription className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">{text}</span>
        {buttons.map((b) => (
          <Button key={b.label} variant="outline" size="sm" onClick={b.run}>
            {b.label}
          </Button>
        ))}
      </AlertDescription>
    </Alert>
  );
}

// ---- the tools ---------------------------------------------------------------------------------

/** Word writes its own styles' names in lower case ("heading 1"). */
const titleOfStyle = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** The document's tools, for the page's toolbox and menus; none while it is only read. */
export function useEditingTools(
  editor: DocxEditorController,
  editing: Editing,
  t: Translate,
  ask: { link(): void; picture(): void },
): readonly EditorTool[] {
  const { editable, unsaved, saving, save } = editing;
  const live = useRef(editor);
  live.current = editor;
  const asked = useRef(ask);
  asked.current = ask;
  const style = editor.pendingRunStyle ?? editor.selectedRunStyle;
  const [bold, italic, underline, strike] = [
    !!style?.bold,
    !!style?.italic,
    !!style?.underline,
    !!style?.strike,
  ];
  const align = editor.selectedParagraph?.style?.align ?? "left";
  // the paragraph's style, by its name in the document; the engine makes the list anew as it draws
  const styles = JSON.stringify(
    editor.availableParagraphStyles.map((s) => ({ id: s.id, label: titleOfStyle(s.name ?? s.id) })),
  );
  const styled = editor.selectedParagraphStyleId ?? "";
  const { canUndo, canRedo, hasUnorderedList: bullets, hasOrderedList: numbers } = editor;
  return useMemo(() => {
    if (!editable) return [];
    const tool = (
      group: string,
      menu: string,
      id: string,
      icon: string,
      run: (e: DocxEditorController) => void,
      more: Partial<EditorTool> = {},
    ): EditorTool => ({
      id,
      label: t(`edit.${id}` as LabelKey),
      icon,
      group,
      menu,
      ...(menu === "format" || id === "link" ? { atSelection: true } : {}),
      run: () => run(live.current),
      ...more,
    });
    const text = (
      id: string,
      icon: string,
      pressed: boolean,
      run: (e: DocxEditorController) => void,
    ) => tool("format", "format", id, icon, run, { pressed });
    const side = (id: "left" | "center" | "right" | "justify") =>
      tool("align", "format", id, `align-${id}`, (e) => e.setAlignment(id), {
        pressed: align === id,
      });
    const choices = JSON.parse(styles) as { id: string; label: string }[];
    return [
      tool("save", "file", "save", "save", () => void save(), {
        key: "Ctrl+S",
        enabled: unsaved && !saving,
      }),
      tool("undo", "edit", "undo", "undo-2", (e) => e.undo(), { key: "Ctrl+Z", enabled: canUndo }),
      tool("undo", "edit", "redo", "redo-2", (e) => e.redo(), {
        key: "Ctrl+Shift+Z",
        enabled: canRedo,
      }),
      ...(choices.length
        ? [
            {
              id: "style",
              label: t("edit.style"),
              group: "style",
              menu: "format",
              atSelection: true,
              value: {
                type: "choice",
                is: styled,
                choices,
                set: (id) => live.current.setParagraphStyle(id || undefined),
              },
            } satisfies EditorTool,
          ]
        : []),
      text("bold", "bold", bold, (e) => e.toggleBold()),
      text("italic", "italic", italic, (e) => e.toggleItalic()),
      text("underline", "underline", underline, (e) => e.toggleUnderline()),
      text("strike", "strikethrough", strike, (e) => e.toggleStrike()),
      tool("list", "format", "bullets", "list", (e) => e.toggleList("unordered"), {
        pressed: bullets,
      }),
      tool("list", "format", "numbers", "list-ordered", (e) => e.toggleList("ordered"), {
        pressed: numbers,
      }),
      side("left"),
      side("center"),
      side("right"),
      side("justify"),
      tool("insert", "insert", "link", "link", () => asked.current.link()),
      tool("insert", "insert", "picture", "picture", () => asked.current.picture()),
      tool("insert", "insert", "table", "table", (e) => e.insertTable()),
    ];
  }, [
    editable,
    unsaved,
    saving,
    save,
    canUndo,
    canRedo,
    bold,
    italic,
    underline,
    strike,
    bullets,
    numbers,
    align,
    styles,
    styled,
    t,
  ]);
}

/** Whether the edits are saved, in a word. */
export function useSavedTool({ editable, saving, unsaved }: Editing, t: Translate) {
  return useMemo<readonly EditorTool[]>(() => {
    if (!editable) return [];
    const is = t(saving ? "edit.saving" : unsaved ? "edit.unsaved" : "edit.saved");
    return [{ id: "saved", label: is, group: "saved", menu: "view", value: { type: "text", is } }];
  }, [editable, saving, unsaved, t]);
}

/** On a phone, whose toolbar has no room for `Saved`: what is typed is not saved by itself, as it is
 * in other files. */
export function NotSaved({ editing, t }: { editing: Editing; t: Translate }) {
  if (!editing.editable || !editing.unsaved) return null;
  return (
    <div
      data-not-saved=""
      className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-sm md:hidden"
    >
      <span role="status">{t("edit.unsaved")}</span>
      <Button size="sm" disabled={editing.saving} onClick={() => void editing.save()}>
        {t("edit.save")}
      </Button>
    </div>
  );
}

/** The address of a link on the selected text. */
export function LinkDialog(p: { t: Translate; editor: DocxEditorController; onClose(): void }) {
  const { t, editor } = p;
  // the selection is the document's: the field takes the focus, not it
  const [range] = useState(editor.activeTextRange);
  const [address, setAddress] = useState(editor.selectedLink ?? "");
  const set = (link: string | undefined) => {
    if (range) editor.setActiveTextRange(range);
    editor.setLink(link);
    p.onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && p.onClose()}>
      <DialogContent aria-describedby={undefined}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const typed = address.trim();
            if (typed) set(/^[a-z][a-z0-9+.-]*:|^#/i.test(typed) ? typed : `https://${typed}`);
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("edit.link").replace("…", "")}</DialogTitle>
          </DialogHeader>
          <Input
            aria-label={t("edit.linkAddress")}
            placeholder="https://"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <DialogFooter>
            {editor.selectedLink ? (
              <Button type="button" variant="ghost" onClick={() => set(undefined)}>
                {t("edit.linkRemove")}
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={p.onClose}>
              {t("edit.cancel")}
            </Button>
            <Button type="submit">{t("edit.apply")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A picture chosen on the person's computer. */
export function PictureField(p: {
  field: RefObject<HTMLInputElement | null>;
  editor: DocxEditorController;
}) {
  return (
    <input
      ref={p.field}
      type="file"
      hidden
      accept="image/png,image/jpeg,image/gif"
      onChange={(e) => {
        const [picture] = e.target.files ?? [];
        e.target.value = "";
        if (picture) void p.editor.insertImageFile(picture).catch(notify);
      }}
    />
  );
}

/** What the engine's context menu offers on text. */
const ENTRIES: Record<string, LabelKey> = {
  cut: "edit.cut",
  copy: "edit.copy",
  paste: "edit.paste",
};

/** The document's context menu, drawn as the page's menus are; in a table, with its rows and
 * columns (the engine offers them on a cell's edge only). */
export const contextMenu =
  (t: Translate, editor: RefObject<DocxEditorController>) => (menu: DocxContextMenuRenderProps) => {
    const { context } = menu;
    const items: PointMenuEntry[] = menu.actions.flatMap((a) => {
      const label = ENTRIES[a.id];
      return label && !a.disabled
        ? [{ label: t(label), onSelect: () => menu.runAction(a.id) }]
        : [];
    });
    const place = context.location;
    const cell = context.tableContext ?? (place && "tableIndex" in place ? place : undefined);
    if (cell) {
      const { tableIndex: table, rowIndex: row, cellIndex: column } = cell;
      const entry = (label: LabelKey, run: (e: DocxEditorController) => void, more = {}) => ({
        label: t(label),
        onSelect: () => run(editor.current),
        ...more,
      });
      items.push(
        entry("edit.rowAbove", (e) => e.insertTableRow(table, row, "above"), { separator: true }),
        entry("edit.rowBelow", (e) => e.insertTableRow(table, row, "below")),
        entry("edit.columnLeft", (e) => e.insertTableColumn(table, column, "left", row)),
        entry("edit.columnRight", (e) => e.insertTableColumn(table, column, "right", row)),
        entry("edit.deleteRow", (e) => e.deleteTableRow(table, row), { separator: true }),
        entry("edit.deleteColumn", (e) => e.deleteTableColumn(table, column, row)),
        entry("edit.deleteTable", (e) => e.deleteTable(table), { destructive: true }),
      );
    }
    return items.length ? (
      <PointMenu
        label={t("viewer.more")}
        at={menu.position}
        items={items}
        onClose={menu.closeMenu}
      />
    ) : null;
  };
