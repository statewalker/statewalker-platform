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
  /** The file this page's last save replaced: still read as the file until the change comes back. */
  before?: Uint8Array;
  /** What the person knows is gone from it. */
  told: Partial<Record<Kept, number>>;
  /** What another engine's edits took out of it, which the person is to know at the next save. */
  owed?: Partial<Record<Kept, number>>;
}
const baselineOf = (bytes: Uint8Array): Baseline => ({ own: bytes, disk: bytes, told: {} });
/** Edits no copy of a document has in its engine, by its URI, for as long as the page is open. */
const drafts = new Map<string, Promise<Draft>>();

/** Edits not saved yet, as the engine `by` wrote them. */
interface Draft {
  baseline: Baseline;
  edited: ArrayBuffer;
  by: EngineId;
  /** The browser kept them. */
  restored?: boolean;
}
/** What the engine is given to open; `draft`: the edits it holds, and not the file as it is saved. */
export interface Opened {
  bytes: ArrayBuffer;
  draft?: Promise<Draft>;
}
/** The edits on their way from this copy, or to it. Meanwhile nothing is typed in it. */
type Move = { to: "other"; draft: Promise<Draft> } | { to: "here"; draft: Promise<Draft> };
type Counts = Partial<Record<Kept, number>>;
/** What is gone by one engine and by another. */
const plus = (a: Counts = {}, b: Counts = {}): Counts => {
  const sum = { ...a };
  for (const kind of Object.keys(b) as Kept[]) sum[kind] = (sum[kind] ?? 0) + (b[kind] ?? 0);
  return sum;
};
/** The draft for the engine `id`. Another engine's is first made a whole file, which the edits that
 * follow are then compared with: the Document Viewer's engine alone leaves things out. */
const forEngine =
  (id: EngineId) =>
  async (draft: Draft): Promise<Draft> => {
    if (draft.by === id) return draft;
    const { own, owed } = draft.baseline;
    const { bytes, lost } =
      draft.by === "extend"
        ? await (await import("./editing.js")).wholeFile(own, bytesOf(draft.edited))
        : { bytes: bytesOf(draft.edited), lost: {} };
    return {
      ...draft,
      baseline: { ...draft.baseline, own: bytes, owed: plus(owed, lost) },
      edited: bytes.slice().buffer as ArrayBuffer,
      by: id,
    };
  };

/** What works on a file with such edits (its versions) knows that there are some. */
const leftUnsaved = new Map<string, () => void>();
function dropDraft(uri: string): void {
  drafts.delete(uri);
  hold(uri, false);
  leftUnsaved.get(uri)?.();
  leftUnsaved.delete(uri);
}

/** The edits are no draft any more: a copy has them, or nobody will. */
function forgetDraft(uri: string, draft: Promise<Draft>): void {
  const other = drafts.get(uri);
  if (other && other !== draft) return;
  dropDraft(uri);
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

/** The engine of the Document Viewer, the one of DOCX Editor, and the one of PPTX Editor. */
export type EngineId = "extend" | "docx-editor" | "pptx-editor";

/** The document as an engine holds it, and the file it makes of it. */
export interface Engine {
  id: EngineId;
  /** Another one after each edit. */
  model: unknown;
  /** The model at this moment, which may not be drawn yet: for an engine whose `edited` writes the
   * document as it is when it is called, and nothing typed after. */
  now?(): unknown;
  /** It has no document to edit: it reads one, or could not. */
  unready?: boolean;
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
  opened?: Opened;
  /** The engine has read `opened`. */
  onImported(opened: Opened): void;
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
  const loaded = !!opened && imported === opened && !editor.unready;
  if (loaded && clean.of !== opened)
    setClean({ of: opened, model: opened.draft ? undefined : model });
  // text being typed joins the model a while later
  const [typed, setTyped] = useState(false);
  const busy = useRef(false);
  /** The file as it is now: as it came, or as a tab of this page saved it since. */
  const known = useRef<Uint8Array>(bytesOf(file.bytes));

  // one document in several tabs: only one of them has edits
  const moves = useRef<Pick<Copy, "leave" | "take" | "saved">>({
    leave() {},
    take: () => false,
    saved() {},
  });
  const [copy] = useState<Copy>(() => ({
    busy: () => busy.current,
    leave: () => moves.current.leave(),
    take: () => moves.current.take(),
    saved: (bytes, before) => moves.current.saved(bytes, before),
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
        dropDraft(uri);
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
    const bytes = known.current;
    const { disk, before } = baseline.current;
    return equal(bytes, disk) || (before && equal(bytes, before)) ? undefined : bytes;
  }, []);

  /** Goes on with edits that were kept. They stay in `drafts` until the engine has them. */
  const goOn = useCallback(
    (draft: Promise<Draft>) => {
      const coming: Move = { to: "here", draft };
      setMove(coming);
      const made = async (left: Draft) => {
        try {
          return await forEngine(by)(left);
        } catch (e) {
          notify(e as Error);
          throw e;
        }
      };
      draft.then(made).then(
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
          if (!now.current.opened) openOnly(known.current);
        },
      );
    },
    [by, changed, openOnly, setMove],
  );

  /** Keeps the edits for the copy that goes on with them, in this page and in the browser. */
  const keepEdits = useCallback(() => {
    const kept = { ...baseline.current };
    hold(uri, true);
    const left = now.current.editor
      .edited(bytesNow.current)
      .then((edited): Draft => ({ baseline: kept, edited, by }));
    drafts.set(uri, left);
    if (!leftUnsaved.has(uri)) leftUnsaved.set(uri, unsavedEdits.leave(uri));
    left.catch((e) => {
      forgetDraft(uri, left);
      notify(e as Error);
    });
    void draftStore.put(uri, async () => {
      // saved since, or given up
      if (drafts.get(uri) !== left) return undefined;
      const { baseline, edited } = await left;
      const { own, disk, told, owed } = baseline;
      return { own, disk, told, owed, edited, by };
    });
    return left;
  }, [uri, by]);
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
    saved(bytes, before) {
      known.current = bytes;
      if (now.current.unsaved || move.current) return;
      openOnly(bytes);
      baseline.current.before = before;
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
    known.current = bytes;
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
          const { own, disk, told, owed, edited } = kept;
          const draft = Promise.resolve<Draft>({
            baseline: { own, disk, told, owed },
            edited,
            by: kept.by ?? "extend",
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
  /** How long the engine took for its file last: a long document is not made one at each pause. */
  const took = useRef(0);
  const keep = useCallback(() => {
    clearTimeout(pause.current);
    void draftStore.put(uri, async () => {
      if (!now.current.unsaved) return undefined;
      const { own, disk, told, owed } = baseline.current;
      const from = performance.now();
      const edited = await now.current.editor.edited(bytesNow.current);
      took.current = performance.now() - from;
      return { own, disk, told, owed, edited, by };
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
        await now.current.editor.prepare?.(base);
        setTyped(false);
        const writing = now.current.editor.edited(bytesNow.current);
        const written = now.current.editor.now?.();
        // text still being typed joins the model as the export starts
        await new Promise((next) => setTimeout(next));
        const saved = {
          of: now.current.opened,
          model: written ?? now.current.editor.model,
        };
        const edited = bytesOf(await writing);
        const { bytes, lost: left } = now.current.editor.merge?.(base, edited) ?? { bytes: edited };
        const lost = plus(base.owed, left);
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
        const before = options.over ?? base.disk;
        // known before the file's change comes back, which is then no news
        baseline.current = { ...base, disk: bytes, before, told: lost };
        try {
          await page.content.write(uri, bytes);
        } catch (e) {
          baseline.current = base;
          throw e;
        }
        known.current = bytes;
        copies.saved(uri, copy, bytes, before);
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
    [uri, copy],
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
