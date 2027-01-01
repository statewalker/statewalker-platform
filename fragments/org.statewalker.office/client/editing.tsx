// Editing a Word document in its viewer: the file its engine makes of it, and the tools. A save
// (saving.tsx) writes the engine's document merged into the file as it was (word-file.ts).

import {
  buildDocModel,
  type DocxContextMenuRenderProps,
  type DocxEditorController,
  parseDocx,
  serializeDocx,
} from "@extend-ai/react-docx";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { PointMenu, type PointMenuEntry } from "@statewalker/core.ui.view-shadcn";
import { type RefObject, useMemo, useRef, useState } from "react";
import type { LabelKey } from "../src/labels.js";
import { AddressDialog, PictureChoice } from "./dialogs.js";
import type { OfficeFile, Translate } from "./frame.js";
import { bytesOf, type Editing, useSaving } from "./saving.js";
import { mergeWord, type Unedited } from "./word-file.js";

/** What the engine writes of a file unedited, made when it is first saved. */
const unedited = new WeakMap<Uint8Array, Unedited>();

async function uneditedOf(own: Uint8Array): Promise<Unedited> {
  const known = unedited.get(own);
  if (known) return known;
  const exported = await exportOf(own);
  const made = { exported, rewritten: await exportOf(exported, true) };
  unedited.set(own, made);
  return made;
}
/** The engine's edits of `own` with all that the engine left out, and what is gone. */
export const wholeFile = async (own: Uint8Array, edited: Uint8Array) =>
  mergeWord(own, await uneditedOf(own), edited);

/** The engine tells of a file it can't read by its status, not by a rejection. */
export const isRefused = (editor: DocxEditorController): boolean =>
  /^(Failed to load|Only \.)/.test(editor.status ?? "");

/** `shown`: whether the document's tab is in sight, once it is known. */
export function useEditing(
  editor: DocxEditorController,
  file: OfficeFile,
  t: Translate,
  shown?: boolean,
): Editing {
  const live = useRef({ editor });
  live.current = { editor };
  const { model, isImporting, viewOnlyReason, canUndo } = editor;
  return useSaving(
    {
      id: "extend",
      model,
      unready: isImporting || isRefused(editor),
      viewOnlyReason,
      canUndo,
      async prepare({ own }) {
        await uneditedOf(own);
      },
      edited: (opened) => editedOf(live, opened),
      merge: ({ own }, edited) => mergeWord(own, unedited.get(own) as Unedited, edited),
    },
    file,
    t,
    shown,
  );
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

/** The address of a link on the selected text. */
export function LinkDialog(p: { t: Translate; editor: DocxEditorController; onClose(): void }) {
  const { editor } = p;
  // the selection is the document's: the field takes the focus, not it
  const [range] = useState(editor.activeTextRange);
  return (
    <AddressDialog
      t={p.t}
      address={editor.selectedLink ?? ""}
      onSet={(link) => {
        if (range) editor.setActiveTextRange(range);
        editor.setLink(link);
      }}
      onClose={p.onClose}
    />
  );
}

/** A picture chosen on the person's computer. */
export const PictureField = (p: {
  field: RefObject<HTMLInputElement | null>;
  editor: DocxEditorController;
}) => <PictureChoice field={p.field} onPicture={(file) => p.editor.insertImageFile(file)} />;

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
