// Editing a document in its viewer, whatever engine draws it: what is unsaved, and how it is saved.
//
// A save writes what the engine gives for the file, after the runtime checked that the file is still
// that one and kept a version of it. A document closed with unsaved edits keeps them in this page,
// and has them again when it is opened again; the browser keeps them too (draft-store.ts), for a
// page that ends before.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { unsavedEdits } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CanEdit, PrepareSave } from "../src/api.js";
import type { LabelKey } from "../src/labels.js";
import { revisionOf } from "../src/revision.js";
import { type Copy, copies } from "./copies.js";
import { draftStore } from "./draft-store.js";
import { currentPage, notify, type OfficeFile, type Translate, tell } from "./frame.js";
import type { Kept } from "./word-file.js";

export const bytesOf = (buffer: ArrayBuffer) => new Uint8Array(buffer);
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The file edited, as it was opened. It stays while the document is open, as Undo goes back to it
 * past every save. */
export interface Baseline {
  own: Uint8Array;
  /** The file as it was last read or written. */
  disk: Uint8Array;
  /** What the person knows is gone from it. */
  told: Partial<Record<Kept, number>>;
  /** What another engine's edits took out of it, which the person is to know at the next save. */
  owed?: Partial<Record<Kept, number>>;
}
const baselineOf = (bytes: Uint8Array): Baseline => ({ own: bytes, disk: bytes, told: {} });
/** Edits of a closed document, by its URI, for as long as the page is open. */
const drafts = new Map<string, Promise<Draft>>();

/** Edits not saved yet, as the engine `by` wrote them. */
interface Draft {
  baseline: Baseline;
  edited: ArrayBuffer;
  by: EngineId;
}
/** The draft for the engine `id`. Another engine's is first made a whole file, which the edits that
 * follow are then compared with: the Document Viewer's engine alone leaves things out. */
const forEngine =
  (id: EngineId) =>
  async (draft: Draft): Promise<Draft> => {
    if (draft.by === id) return draft;
    const { own, disk, told } = draft.baseline;
    const { bytes, lost } =
      draft.by === "extend"
        ? await (await import("./editing.js")).wholeFile(own, bytesOf(draft.edited))
        : { bytes: bytesOf(draft.edited), lost: {} };
    return {
      baseline: { own: bytes, disk, told, owed: lost },
      edited: bytes.slice().buffer as ArrayBuffer,
      by: id,
    };
  };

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

/** The engine of the Document Viewer, the one of DOCX Editor, and the one of PPTX Editor. */
export type EngineId = "extend" | "docx-editor" | "pptx-editor";

/** The document as an engine holds it, and the file it makes of it. */
export interface Engine {
  id: EngineId;
  /** Another one after each edit. */
  model: unknown;
  /** How many documents it has loaded. */
  documentLoadNonce: number;
  isImporting: boolean;
  /** Why the document can only be read. */
  viewOnlyReason?: unknown;
  canUndo: boolean;
  /** What a save needs of the file before the edits are read. */
  prepare?(base: Baseline): Promise<void>;
  /** The engine's file of the document as edited; `opened` is what it was read from. */
  edited(opened: ArrayBuffer): Promise<ArrayBuffer>;
  /** The file to write, and what it has no more; without it, the engine's. */
  merge?(
    base: Baseline,
    edited: Uint8Array,
  ): { bytes: Uint8Array; lost: Partial<Record<Kept, number>> };
}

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
  opened?: { bytes: ArrayBuffer };
}

/** `shown`: whether the document's tab is in sight, once it is known. */
export function useSaving(
  editor: Engine,
  file: OfficeFile,
  t: Translate,
  shown?: boolean,
): Editing {
  const { uri, name, readOnly = false } = file;
  const { id: by } = editor;
  const [editable, setEditable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [question, setQuestion] = useState<Question>();
  // `after`: the engine's count of loaded documents before it, so it is known when it has this one
  const [opened, setOpened] = useState<{ bytes: ArrayBuffer; after: number }>();
  /** What the engine's model was read from. */
  const bytesNow = useRef<ArrayBuffer>(new ArrayBuffer(0));
  if (opened) bytesNow.current = opened.bytes;
  const baseline = useRef<Baseline>(baselineOf(new Uint8Array()));

  // the model the file has: any other one is an edit
  const [clean, setClean] = useState<{ nonce: number; model?: unknown }>({ nonce: -1 });
  const draft = useRef(false);
  const { model, documentLoadNonce: nonce, isImporting } = editor;
  const loaded = !!opened && !isImporting && nonce !== opened.after;
  if (loaded && clean.nonce !== nonce)
    setClean({ nonce, model: draft.current ? undefined : model });
  // text being typed joins the model a while later
  const [typed, setTyped] = useState(false);
  const busy = useRef(false);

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
  const unsaved =
    editable && !held && loaded && clean.nonce === nonce && (typed || clean.model !== model);

  const now = useRef({ editor, unsaved });
  now.current = { editor, unsaved };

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

  const openOnly = useCallback((bytes: Uint8Array) => {
    draft.current = false;
    looked.current = true;
    baseline.current = baselineOf(bytes);
    setTyped(false);
    setQuestion(undefined);
    setOpened({
      bytes: bytes.slice().buffer as ArrayBuffer,
      after: now.current.editor.documentLoadNonce,
    });
  }, []);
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

  /** Goes on with edits that were kept; `bytes`: the file as it is now. */
  const goOn = useCallback((kept: Draft, bytes: Uint8Array) => {
    looked.current = true;
    draft.current = true;
    baseline.current = kept.baseline;
    setOpened({ bytes: kept.edited, after: now.current.editor.documentLoadNonce });
    setQuestion(equal(kept.baseline.disk, bytes) ? undefined : { ask: "conflict", theirs: bytes });
  }, []);

  /** Keeps the edits for the copy that goes on with them, in this page and in the browser. */
  const keepEdits = useCallback(() => {
    const kept = { ...baseline.current };
    hold(uri, true);
    const left = now.current.editor
      .edited(bytesNow.current)
      .then((edited) => ({ baseline: kept, edited, by }));
    drafts.set(uri, left);
    void draftStore.put(uri, async () => {
      // saved since, or given up
      if (!drafts.has(uri)) return undefined;
      const { baseline, edited } = await left;
      const { own, disk, told } = baseline;
      return { own, disk, told, edited, by };
    });
    return left;
  }, [uri, by]);
  moves.current = {
    // the edits go on in another tab: this one shows the file as it is saved
    leave() {
      clearTimeout(pause.current);
      const saved = () => openOnly(baseline.current.disk);
      if (now.current.unsaved) void keepEdits().then(saved, saved);
      // they were on their way to this one
      else if (draft.current) saved();
    },
    take() {
      const left = drafts.get(uri);
      if (!left) return false;
      void left.then(forEngine(by)).then((kept) => goOn(kept, bytesOf(file.bytes)), notify);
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
      remove();
    };
    // only when the document is closed, not when a text changes
  }, [uri, readOnly, copy, keepEdits]);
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
    const left = readOnly || elsewhere() ? undefined : drafts.get(uri);
    if (elsewhere()) {
      if (!equal(bytes, baseline.current.disk)) openOnly(bytes);
    } else if (left) {
      copies.claim(uri, copy);
      void left.then(forEngine(by)).then((kept) => live && goOn(kept, bytes), notify);
    } else if (!looked.current && !readOnly) {
      void (async () => {
        const kept = await draftStore.get(uri);
        // who may only read now sees the file, not what they once typed
        const may =
          kept &&
          ((await currentPage()
            ?.run(CanEdit.id, { uri })
            .catch(() => undefined)) as { editable: boolean } | undefined);
        if (!live) return;
        if (elsewhere()) openOnly(bytes);
        else if (kept && may?.editable) {
          copies.claim(uri, copy);
          const { own, disk, told, edited } = kept;
          const draft = { baseline: { own, disk, told }, edited, by: kept.by ?? "extend" };
          const ours = await forEngine(by)(draft);
          if (!live) return;
          goOn(ours, bytes);
          // undo does not go back behind them
          if (equal(disk, bytes)) setQuestion({ ask: "restored", file: bytes });
        } else if (kept) openOnly(bytes);
        else open(bytes);
      })();
    } else if (equal(bytes, baseline.current.disk)) return;
    else if (now.current.unsaved) setQuestion({ ask: "conflict", theirs: bytes });
    else open(bytes);
    return () => {
      live = false;
    };
  }, [file, uri, open, openOnly, goOn, readOnly, copy, by]);

  // the draft is kept until its edits are this document's: it may be closed before
  const taken = draft.current && unsaved;
  useEffect(() => {
    if (!taken) return;
    drafts.delete(uri);
    hold(uri, false);
  }, [taken, uri]);

  // the browser keeps the edits once nothing is typed for a while, and when the page goes out of sight
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** How long the engine took for its file last: a long document is not made one at each pause. */
  const took = useRef(0);
  const keep = useCallback(() => {
    clearTimeout(pause.current);
    void draftStore.put(uri, async () => {
      if (!now.current.unsaved) return undefined;
      const { own, disk, told } = baseline.current;
      const from = performance.now();
      const edited = await now.current.editor.edited(bytesNow.current);
      took.current = performance.now() - from;
      return { own, disk, told, edited, by };
    });
  }, [uri, by]);
  const keepSoon = useCallback(() => {
    clearTimeout(pause.current);
    pause.current = setTimeout(keep, Math.max(PAUSE_MS, took.current * 10));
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
  const clear = editable && !held && loaded && clean.nonce === nonce && !unsaved && !draft.current;
  useEffect(() => {
    if (!clear) return;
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
      if (!page || busy.current) return false;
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
        await now.current.editor.prepare?.(base);
        setTyped(false);
        const writing = now.current.editor.edited(bytesNow.current);
        // text still being typed joins the model as the export starts
        await new Promise((next) => setTimeout(next));
        const saved = {
          nonce: now.current.editor.documentLoadNonce,
          model: now.current.editor.model,
        };
        const edited = bytesOf(await writing);
        const { bytes, lost } = now.current.editor.merge?.(base, edited) ?? {
          bytes: edited,
          lost: base.owed ?? {},
        };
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
        baseline.current = { ...base, disk: bytes, told: lost };
        try {
          await page.content.write(uri, bytes);
        } catch (e) {
          baseline.current = base;
          throw e;
        }
        draft.current = false;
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
    editable: editable && !readOnly && !held && !editor.viewOnlyReason,
    unsaved,
    saving,
    question: held
      ? { ask: "elsewhere", go: () => copies.give(uri, copy) }
      : question?.ask === "restored" && (typed || editor.canUndo)
        ? { ...question, since: true }
        : question,
    opened,
    onTyped: () => {
      copies.claim(uri, copy);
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

/** Whether `element` is in sight, its tab in front; undefined until it is known. */
export function useShown(element: HTMLElement | null): boolean | undefined {
  const [shown, setShown] = useState<boolean>();
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((seen) => setShown(seen.at(-1)?.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return shown;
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
