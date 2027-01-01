// The tools of a Word document open in DOCX Editor (docx.tsx). The package's own bars are not shown:
// each of its commands the page offers is one of the page's tools, under the same id, name and keys
// as in the Document Viewer (editing.tsx), and after them those which that one lacks.

import type { Editor, EditorSnapshot } from "@docx-editor.dev/core/contracts/editor";
import {
  type ChromeSlotId,
  commandForSlotValue,
  runToolbarCommand,
  toolbarCommandState,
} from "@docx-editor.dev/core/editor";
import { useEditorState } from "@docx-editor.dev/react";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { PointMenu, type PointMenuEntry } from "@statewalker/core.ui.view-shadcn";
import { useMemo, useRef } from "react";
import type { LabelKey } from "../src/labels.js";
import type { Translate } from "./frame.js";
import type { Editing } from "./saving.js";

type Command = Parameters<Editor["exec"]>[0];

/** Runs a command and gives the keys back to the text. */
export function act(editor: Editor | null, command: Command | null): boolean {
  if (!editor || !command) return false;
  const done = editor.exec(command).ok;
  editor.focus();
  return done;
}

/** Puts the cursor after the selected text, which an insertion would otherwise replace. */
export function afterSelection(editor: Editor): void {
  const range = editor.getSelectionRange();
  if (!range) return;
  const { anchor, head } = range;
  const at = anchor.blockId === head.blockId && anchor.offset > head.offset ? anchor : head;
  editor.exec({ type: "setSelection", range: { anchor: at, head: at } });
}

/** The tools that are one command of the engine: id, its name there, and where it is shown. */
const COMMANDS: readonly {
  id: string;
  slot: ChromeSlotId;
  group: string;
  menu: string;
  /** Without one it is in its menu only. */
  icon?: string;
  key?: string;
  /** It is on or off where the cursor is. */
  pressed?: boolean;
}[] = [
  { id: "undo", slot: "history.undo", group: "undo", menu: "edit", icon: "undo-2", key: "Ctrl+Z" },
  {
    id: "redo",
    slot: "history.redo",
    group: "undo",
    menu: "edit",
    icon: "redo-2",
    key: "Ctrl+Shift+Z",
  },
  ...(
    [
      ["bold", "text.bold", "bold"],
      ["italic", "text.italic", "italic"],
      ["underline", "text.underline", "underline"],
      ["strike", "text.strike", "strikethrough"],
      ["superscript", "script.super"],
      ["subscript", "script.sub"],
    ] as const
  ).map(([id, slot, icon]) => ({
    id,
    slot,
    group: "format",
    menu: "format",
    pressed: true,
    ...(icon ? { icon } : {}),
  })),
  { id: "clear", slot: "format.clear", group: "format", menu: "format" },
  {
    id: "bullets",
    slot: "list.bullet",
    group: "list",
    menu: "format",
    icon: "list",
    pressed: true,
  },
  {
    id: "numbers",
    slot: "list.numbered",
    group: "list",
    menu: "format",
    icon: "list-ordered",
    pressed: true,
  },
  { id: "indent", slot: "list.indent", group: "list", menu: "format" },
  { id: "outdent", slot: "list.outdent", group: "list", menu: "format" },
  ...(["left", "center", "right", "justify"] as const).map((id) => ({
    id,
    slot: `alignment.${id}` as const,
    group: "align",
    menu: "format",
    icon: `align-${id}`,
    pressed: true,
  })),
  { id: "pageBreak", slot: "insert.pageBreak", group: "insert", menu: "insert" },
  { id: "footnote", slot: "insert.footnote", group: "insert", menu: "insert" },
  { id: "header", slot: "insert.header", group: "insert", menu: "insert" },
  { id: "footer", slot: "insert.footer", group: "insert", menu: "insert" },
  { id: "pageNumber", slot: "insert.pageNumber", group: "insert", menu: "insert" },
];
const SPACINGS = [1, 1.15, 1.5, 2];
/** In points; the engine takes halves of them, as Word's files do. */
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
/** The colours of the text, by name, as the engine takes them: without a "#". */
const COLORS: readonly (readonly [value: string, name: LabelKey])[] = [
  ["auto", "color.automatic"],
  ["000000", "color.black"],
  ["7f7f7f", "color.gray"],
  ["c00000", "color.red"],
  ["ed7d31", "color.orange"],
  ["548235", "color.green"],
  ["2f5496", "color.blue"],
  ["7030a0", "color.purple"],
];
/** Word knows its highlights by name only. */
const HIGHLIGHTS: readonly (readonly [value: string, name: LabelKey])[] = [
  ["none", "color.none"],
  ["yellow", "color.yellow"],
  ["green", "color.green"],
  ["cyan", "color.blue"],
  ["magenta", "color.pink"],
  ["lightGray", "color.gray"],
];
/** Word writes its own styles' names in lower case ("heading 1"). */
const titled = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** What the text has where the cursor is, of what a choice sets. */
const textNow = ({ formatting: f }: EditorSnapshot) =>
  JSON.stringify({
    style: f?.styleId ?? "",
    font: f?.fontFamily ?? "",
    size: f?.fontSizePt ? String(f.fontSizePt) : "",
    color: f?.color?.kind === "hex" ? f.color.value.replace("#", "").toLowerCase() : "auto",
    highlight: f?.highlight ?? "none",
    spacing: f?.lineSpacing?.rule === "multiple" ? String(f.lineSpacing.value) : "",
  });
/** A new table: as the Document Viewer makes it. */
const TABLE = { type: "insertTable", rows: 3, cols: 3 } satisfies Command;

/** The tools that are one of some choices. */
type Chosen = "style" | "font" | "size" | "color" | "highlight" | "spacing";
const CHOICES: Record<Chosen, { slot: ChromeSlotId; label: LabelKey; menuOnly?: boolean }> = {
  style: { slot: "styles.style", label: "edit.style" },
  font: { slot: "font.family", label: "edit.font", menuOnly: true },
  size: { slot: "font.size", label: "edit.fontSize", menuOnly: true },
  color: { slot: "text.color", label: "edit.color", menuOnly: true },
  highlight: { slot: "text.highlight", label: "edit.highlight", menuOnly: true },
  spacing: { slot: "list.lineSpacing", label: "edit.lineSpacing", menuOnly: true },
};

const insertTable = (editor: Editor) => {
  afterSelection(editor);
  act(editor, TABLE);
};

/** The document's tools, for the page's toolbox and menus; none while it is only read. */
export function useDocxTools(
  editor: Editor | null,
  { editable, unsaved, saving, save }: Editing,
  t: Translate,
  ask: { link(): void; picture(): void; pageSetup(): void; find(): void },
): readonly EditorTool[] {
  const asked = useRef(ask);
  asked.current = ask;
  // a line for each command: whether it can run now, and whether it is on
  const states = useEditorState(() =>
    COMMANDS.map(({ slot, pressed }) => {
      const { enabled, active } = toolbarCommandState(editor, slot);
      return `${enabled ? 1 : 0}${pressed && active ? 1 : 0}`;
    }).join(),
  );
  const text = useEditorState(textNow);
  const fonts = useEditorState(() => [...(editor?.getAvailableFonts() ?? [])].sort().join("\n"));
  const inHeader = useEditorState(() => !!editor?.getHeaderFooterState()?.editing);
  return useMemo(() => {
    if (!editable || !editor) return [];
    const now = states.split(",");
    const tool = (
      id: string,
      group: string,
      menu: string,
      icon: string | undefined,
      run: () => void,
      more: Partial<EditorTool> = {},
    ): EditorTool => ({
      id,
      label: t(`edit.${id}` as LabelKey),
      ...(icon ? { icon } : { menuOnly: true }),
      group,
      menu,
      ...(icon && (menu === "format" || id === "link") ? { atSelection: true } : {}),
      run,
      ...more,
    });
    const of = new Map(
      COMMANDS.map(({ id, slot, group, menu, icon, key, pressed }, i) => [
        id,
        tool(
          id,
          group,
          menu,
          icon,
          () => {
            if (group === "insert" && id !== "header" && id !== "footer") afterSelection(editor);
            runToolbarCommand(editor, slot);
            editor.focus();
          },
          {
            enabled: now[i]?.[0] === "1",
            ...(pressed ? { pressed: now[i]?.[1] === "1" } : {}),
            ...(key ? { key } : {}),
          },
        ),
      ]),
    );
    const is = JSON.parse(text) as Record<Chosen, string>;
    const choice = (
      id: Chosen,
      group: string,
      choices: readonly (readonly [id: string, label: string])[],
      engineValue: (id: string) => unknown = (id) => id,
    ): EditorTool => ({
      id,
      label: t(CHOICES[id].label),
      group,
      menu: "format",
      // the others show a word that says nothing without its name
      ...(["style", "font", "size"].includes(id) ? { atSelection: true } : {}),
      ...(CHOICES[id].menuOnly ? { menuOnly: true } : {}),
      value: {
        type: "choice",
        is: is[id],
        // what the text has is a choice too, also when it is none of the usual ones
        choices: [
          ...(is[id] && !choices.some(([known]) => known === is[id]) ? [[is[id], is[id]]] : []),
          ...choices,
        ].map(([id = "", label = ""]) => ({ id, label })),
        set: (chosen) =>
          void act(editor, commandForSlotValue(CHOICES[id].slot, engineValue(chosen))),
      },
    });
    const numbers = (of: readonly number[]) =>
      of.map((n) => [String(n), n.toLocaleString(t("viewer.locale"))] as const);
    const named = (of: typeof COLORS) => of.map(([value, name]) => [value, t(name)] as const);
    const styles = editor
      .getDocumentStyles()
      .filter(
        (s) => s.type === "paragraph" && ((!s.hidden && !s.semiHidden) || s.styleId === is.style),
      )
      .map((s) => [s.styleId, titled(s.name)] as const);
    const some = (...ids: string[]) => ids.flatMap((id) => of.get(id) ?? []);
    return [
      tool("save", "file", "file", "save", () => void save(), {
        key: "Ctrl+S",
        enabled: unsaved && !saving,
      }),
      tool("pageSetup", "file", "file", undefined, () => asked.current.pageSetup()),
      ...some("undo", "redo"),
      tool("find", "find", "edit", "search", () => asked.current.find(), { key: "Ctrl+F" }),
      choice("style", "style", styles),
      choice(
        "font",
        "font",
        fonts.split("\n").map((name) => [name, name] as const),
      ),
      choice("size", "font", numbers(SIZES), (id) => Number(id) * 2),
      ...some("bold", "italic", "underline", "strike", "superscript", "subscript", "clear"),
      choice("color", "color", named(COLORS)),
      choice("highlight", "color", named(HIGHLIGHTS)),
      ...some("bullets", "numbers", "indent", "outdent"),
      ...some("left", "center", "right", "justify"),
      choice("spacing", "spacing", numbers(SPACINGS), Number),
      tool("link", "insert", "insert", "link", () => asked.current.link()),
      tool("picture", "insert", "insert", "picture", () => asked.current.picture()),
      tool("table", "insert", "insert", "table", () => insertTable(editor), {
        enabled: editor.can(TABLE).ok,
      }),
      ...some("pageBreak", "footnote"),
      ...some("header", "footer", "pageNumber"),
      ...(inHeader
        ? [
            tool("leaveHeader", "insert", "insert", undefined, () =>
              act(editor, { type: "exitHeaderFooter" }),
            ),
          ]
        : []),
    ];
  }, [editor, editable, unsaved, saving, save, states, text, fonts, inHeader, t]);
}

/** The menu of the text under the pointer: what today's editor offers there. */
export function DocxMenu(p: {
  t: Translate;
  editor: Editor;
  at: { x: number; y: number };
  onClose(): void;
}) {
  const { t, editor } = p;
  const entry = (label: LabelKey, command: Command, more = {}): PointMenuEntry[] =>
    editor.can(command).ok
      ? [{ label: t(label), onSelect: () => act(editor, command), ...more }]
      : [];
  const table = editor.snapshot().table;
  const items = [
    ...entry("edit.cut", { type: "cut" }),
    ...entry("edit.copy", { type: "copy" }),
    {
      label: t("edit.paste"),
      onSelect: () =>
        void navigator.clipboard
          .readText()
          .then((text) => act(editor, { type: "paste", text }))
          .catch(() => editor.focus()),
    },
    ...(table
      ? [
          ...entry("edit.rowAbove", { type: "insertRow", where: "above" }, { separator: true }),
          ...entry("edit.rowBelow", { type: "insertRow", where: "below" }),
          ...entry("edit.columnLeft", { type: "insertColumn", where: "left" }),
          ...entry("edit.columnRight", { type: "insertColumn", where: "right" }),
          ...entry("edit.deleteRow", { type: "deleteRow" }, { separator: true }),
          ...entry("edit.deleteColumn", { type: "deleteColumn" }),
          ...entry("edit.deleteTable", { type: "deleteTable" }, { destructive: true }),
        ]
      : []),
  ];
  return <PointMenu label={t("viewer.more")} at={p.at} items={items} onClose={p.onClose} />;
}
