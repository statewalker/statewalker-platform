// Editing a Word document in its viewer: what is unsaved, how it is saved, and the tools.
//
// A save writes the engine's document merged into the file as it was (word-file.ts), after the
// runtime checked that the file is still that one and kept a version of it. A document closed with
// unsaved edits keeps them in this page, and has them again when it is opened again.

import {
  buildDocModel,
  type DocxContextMenuRenderProps,
  type DocxEditorController,
  parseDocx,
  serializeDocx,
} from "@extend-ai/react-docx";
import type { EditorTool } from "@statewalker/core.sdk/client";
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
  NativeSelect,
  PointMenu,
  type PointMenuEntry,
} from "@statewalker/core.ui.view-shadcn";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CanEdit, PrepareSave } from "../src/api.js";
import type { LabelKey } from "../src/labels.js";
import { revisionOf } from "../src/revision.js";
import { currentPage, notify, type OfficeFile, type Translate, tell } from "./frame.js";
import { type Kept, mergeWord } from "./word-file.js";

const bytesOf = (buffer: ArrayBuffer) => new Uint8Array(buffer);
const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/** The file edited: its bytes, and what the engine writes of them unedited (made when needed). */
interface Baseline {
  own: Uint8Array;
  exported?: Uint8Array;
}
/** Edits of a closed document, by its URI, for as long as the page is open. */
const drafts = new Map<string, Promise<{ baseline: Baseline; edited: ArrayBuffer }>>();

const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
/** Asks before the page is left while anything is unsaved: `by` holds something, or not. */
const holders = new Set<unknown>();
function hold(by: unknown, unsaved: boolean): void {
  if (unsaved) holders.add(by);
  else holders.delete(by);
  if (holders.size) addEventListener("beforeunload", leaving);
  else removeEventListener("beforeunload", leaving);
}

async function exportOf({ own }: Baseline): Promise<Uint8Array> {
  const parts = await parseDocx(own.slice().buffer as ArrayBuffer);
  return bytesOf(await serializeDocx(await buildDocModel(parts), parts));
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

export function useEditing(editor: DocxEditorController, file: OfficeFile, t: Translate): Editing {
  const { uri, name } = file;
  const [editable, setEditable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [question, setQuestion] = useState<Question>();
  const [opened, setOpened] = useState<{ bytes: ArrayBuffer }>();
  const baseline = useRef<Baseline>({ own: new Uint8Array() });

  // the model the file has: any other one is an edit
  const [clean, setClean] = useState<{ nonce: number; model?: unknown }>({ nonce: -1 });
  const draft = useRef(false);
  const { model, documentLoadNonce: nonce, isImporting } = editor;
  if (opened && !isImporting && clean.nonce !== nonce)
    setClean({ nonce, model: draft.current ? undefined : model });
  // text being typed joins the model a while later
  const [typed, setTyped] = useState(false);
  const unsaved =
    editable &&
    !!opened &&
    !isImporting &&
    clean.nonce === nonce &&
    (typed || clean.model !== model);

  const now = useRef({ editor, unsaved });
  now.current = { editor, unsaved };

  useEffect(() => {
    let live = true;
    (currentPage()?.run(CanEdit.id, { uri }) as Promise<{ editable: boolean }> | undefined)
      ?.then((answer) => live && setEditable(answer.editable))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [uri]);

  const open = useCallback((bytes: Uint8Array) => {
    draft.current = false;
    baseline.current = { own: bytes };
    setTyped(false);
    setQuestion(undefined);
    setOpened({ bytes: bytes.slice().buffer as ArrayBuffer });
  }, []);

  // the file, first or changed: opened, unless it is what was just saved, or there are edits
  useEffect(() => {
    let live = true;
    const bytes = bytesOf(file.bytes);
    const left = drafts.get(uri);
    if (left) {
      void left.then((kept) => {
        if (!live) return;
        drafts.delete(uri);
        hold(uri, false);
        draft.current = true;
        baseline.current = kept.baseline;
        setOpened({ bytes: kept.edited });
        if (!equal(kept.baseline.own, bytes)) setQuestion({ ask: "conflict", theirs: bytes });
      });
    } else if (equal(bytes, baseline.current.own)) return;
    else if (now.current.unsaved) setQuestion({ ask: "conflict", theirs: bytes });
    else open(bytes);
    return () => {
      live = false;
    };
  }, [file, uri, open]);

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
        now.current.editor.getDocxBytes().then((edited) => ({ baseline: kept, edited })),
      );
      tell("info", t("edit.draft").replace("{name}", name));
    },
    // only when the document is closed, not when a text changes
    [uri],
  );

  const busy = useRef(false);
  /** `over`: the file that this save replaces, when it is not the one edited (Keep mine);
   * `accepted`: what the person was asked already. */
  const write = useCallback(
    async (options: { over?: Uint8Array; accepted?: readonly Question["ask"][] } = {}) => {
      const page = currentPage();
      if (!page || busy.current) return;
      busy.current = true;
      let done = false;
      setSaving(true);
      const again = (ask: Question["ask"]) => () =>
        void write({ ...options, accepted: [...(options.accepted ?? []), ask] });
      try {
        const base = baseline.current;
        base.exported ??= await exportOf(base);
        setTyped(false);
        const writing = now.current.editor.getDocxBytes();
        // text still being typed joins the model as the export starts
        await new Promise((next) => setTimeout(next));
        const saved = {
          nonce: now.current.editor.documentLoadNonce,
          model: now.current.editor.model,
        };
        const edited = bytesOf(await writing);
        const { bytes, lost } = mergeWord(base.own, base.exported, edited);
        const missing = Object.keys(lost) as Kept[];
        if (missing.length && !options.accepted?.includes("lost"))
          return setQuestion({ ask: "lost", lost: missing, go: again("lost") });
        const checked = (await page.run(PrepareSave.id, {
          uri,
          rev: revisionOf(options.over ?? base.own),
        })) as { state: "ready" | "changed"; version?: "kept" | "none" | "failed" };
        if (checked.state === "changed") {
          const theirs = await page.content.read(uri);
          return setQuestion({ ask: "conflict", theirs: theirs ?? new Uint8Array() });
        }
        if (checked.version === "failed" && !options.accepted?.includes("version"))
          return setQuestion({ ask: "version", go: again("version") });
        // known before the file's change comes back, which is then no news
        baseline.current = { own: bytes, exported: edited };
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
    },
    [uri],
  );

  return {
    editable: editable && !editor.viewOnlyReason,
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

// ---- the tools ---------------------------------------------------------------------------------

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
    t,
  ]);
}

/** Word writes its own styles' names in lower case ("heading 1"). */
const titleOfStyle = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** The paragraph's style, by its name in the document. */
export function StyleControl({ editor, t }: { editor: DocxEditorController; t: Translate }) {
  const styles = editor.availableParagraphStyles;
  if (!styles.length) return null;
  const current = editor.selectedParagraphStyleId ?? "";
  return (
    <NativeSelect
      aria-label={t("edit.style")}
      title={t("edit.style")}
      className="h-7 w-36 py-0 text-sm"
      value={current}
      onChange={(e) => editor.setParagraphStyle(e.target.value || undefined)}
    >
      {styles.some((s) => s.id === current) ? null : <option value={current} />}
      {styles.map((s) => (
        <option key={s.id} value={s.id}>
          {titleOfStyle(s.name ?? s.id)}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Whether the edits are saved, in a word. */
export function Saved({ editing, t }: { editing: Editing; t: Translate }) {
  if (!editing.editable) return null;
  return (
    <span role="status" className="text-xs text-muted-foreground">
      {t(editing.saving ? "edit.saving" : editing.unsaved ? "edit.unsaved" : "edit.saved")}
    </span>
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
