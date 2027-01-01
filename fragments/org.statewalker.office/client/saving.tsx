// Editing a document in its viewer, whatever engine draws it: what is unsaved, and how it is saved.
//
// A save writes what the engine gives for the file, after the runtime checked that the file is still
// that one and kept a version of it. A document closed with unsaved edits keeps them in this page,
// and has them again when it is opened again.

import type { EditorTool } from "@statewalker/core.sdk/client";
import { unsavedEdits } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CanEdit, PrepareSave } from "../src/api.js";
import type { LabelKey } from "../src/labels.js";
import { revisionOf } from "../src/revision.js";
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
}
const baselineOf = (bytes: Uint8Array): Baseline => ({ own: bytes, disk: bytes, told: {} });
/** Edits of a closed document, by its URI, for as long as the page is open. */
const drafts = new Map<string, Promise<{ baseline: Baseline; edited: ArrayBuffer }>>();

/** How long a document closed with edits may take to be drawn again before its person is told. */
const REDRAWN_MS = 2000;

const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
/** Asks before the page is left while anything is unsaved: `by` holds something, or not. */
const holders = new Set<unknown>();
function hold(by: unknown, unsaved: boolean): void {
  if (unsaved) holders.add(by);
  else holders.delete(by);
  if (holders.size) addEventListener("beforeunload", leaving);
  else removeEventListener("beforeunload", leaving);
}

/** The document as an engine holds it, and the file it makes of it. */
export interface Engine {
  /** Another one after each edit. */
  model: unknown;
  /** How many documents it has loaded. */
  documentLoadNonce: number;
  isImporting: boolean;
  /** Why the document can only be read. */
  viewOnlyReason?: unknown;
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
  | { ask: "version"; go(): void };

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
  dismiss(): void;
  /** What the engine is to open now: the file, or the edits left unsaved in it. */
  opened?: { bytes: ArrayBuffer };
}

export function useSaving(editor: Engine, file: OfficeFile, t: Translate): Editing {
  const { uri, name, readOnly = false } = file;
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
  const unsaved = editable && loaded && clean.nonce === nonce && (typed || clean.model !== model);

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

  const open = useCallback(
    (bytes: Uint8Array) => {
      draft.current = false;
      if (!readOnly) {
        drafts.delete(uri);
        hold(uri, false);
      }
      baseline.current = baselineOf(bytes);
      setTyped(false);
      setQuestion(undefined);
      setOpened({
        bytes: bytes.slice().buffer as ArrayBuffer,
        after: now.current.editor.documentLoadNonce,
      });
    },
    [uri, readOnly],
  );

  // the file, first or changed: opened, unless it is what was just saved, or there are edits
  useEffect(() => {
    let live = true;
    const bytes = bytesOf(file.bytes);
    // edits left unsaved are for the editor
    const left = readOnly ? undefined : drafts.get(uri);
    if (left) {
      void left.then((kept) => {
        if (!live) return;
        draft.current = true;
        baseline.current = kept.baseline;
        setOpened({ bytes: kept.edited, after: now.current.editor.documentLoadNonce });
        if (!equal(kept.baseline.disk, bytes)) setQuestion({ ask: "conflict", theirs: bytes });
      });
    } else if (equal(bytes, baseline.current.disk)) return;
    else if (now.current.unsaved) setQuestion({ ask: "conflict", theirs: bytes });
    else open(bytes);
    return () => {
      live = false;
    };
  }, [file, uri, open, readOnly]);

  // the draft is kept until its edits are this document's: it may be closed before
  const taken = draft.current && unsaved;
  useEffect(() => {
    if (!taken) return;
    drafts.delete(uri);
    hold(uri, false);
  }, [taken, uri]);

  useEffect(() => {
    const me = {};
    hold(me, unsaved);
    return () => hold(me, false);
  }, [unsaved]);

  // closed with edits: they are kept for when it is opened again
  useEffect(
    () => () => {
      if (!now.current.unsaved) return;
      const kept = { ...baseline.current };
      hold(uri, true);
      drafts.set(
        uri,
        now.current.editor.edited(bytesNow.current).then((edited) => ({ baseline: kept, edited })),
      );
      // not when it is only drawn anew (a tab moved): it takes its edits again at once
      setTimeout(() => {
        if (drafts.has(uri)) tell("info", t("edit.draft").replace("{name}", name));
      }, REDRAWN_MS);
    },
    // only when the document is closed, not when a text changes
    [uri],
  );

  const busy = useRef(false);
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
          lost: {},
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
    editable: editable && !readOnly && !editor.viewOnlyReason,
    unsaved,
    saving,
    question,
    opened,
    onTyped: () => setTyped(true),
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
    question.ask === "conflict"
      ? [
          t("edit.conflict"),
          [
            { label: t("edit.keepMine"), run: editing.keepMine },
            { label: t("edit.takeTheirs"), run: editing.takeTheirs },
          ],
        ]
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
