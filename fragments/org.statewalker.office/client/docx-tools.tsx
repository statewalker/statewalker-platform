// The tools of a Word document open in DOCX Editor (docx.tsx). The package's own bars are not shown:
// each of its commands the page offers is one of the page's tools, under the same id, name and keys
// as in the Document Viewer (editing.tsx), and after them those which that one lacks.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import {
  type ChromeSlotId,
  commandForSlotValue,
  runToolbarCommand,
  toolbarCommandState,
} from "@docx-editor.dev/core/editor";
import { useEditorState } from "@docx-editor.dev/react";
import type { EditorTool } from "@statewalker/core.sdk/client";
import {
  Button,
  NativeSelect,
  PointMenu,
  type PointMenuEntry,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useMemo, useRef, useState } from "react";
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
/** A new table: as the Document Viewer makes it. */
const TABLE = { type: "insertTable", rows: 3, cols: 3 } satisfies Command;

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
  const spacing = useEditorState(({ formatting }) =>
    formatting?.lineSpacing?.rule === "multiple" ? formatting.lineSpacing.value : undefined,
  );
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
    const some = (...ids: string[]) => ids.flatMap((id) => of.get(id) ?? []);
    return [
      tool("save", "file", "file", "save", () => void save(), {
        key: "Ctrl+S",
        enabled: unsaved && !saving,
      }),
      tool("pageSetup", "file", "file", undefined, () => asked.current.pageSetup()),
      ...some("undo", "redo"),
      tool("find", "find", "edit", "search", () => asked.current.find(), { key: "Ctrl+F" }),
      ...some("bold", "italic", "underline", "strike", "superscript", "subscript", "clear"),
      ...some("bullets", "numbers", "indent", "outdent"),
      ...some("left", "center", "right", "justify"),
      ...SPACINGS.map((n) =>
        tool(
          `lineSpacing-${n}`,
          "spacing",
          "format",
          undefined,
          () => act(editor, commandForSlotValue("list.lineSpacing", n)),
          {
            label: t("edit.lineSpacing").replace("{n}", n.toLocaleString(t("viewer.locale"))),
            pressed: spacing === n,
          },
        ),
      ),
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
  }, [editor, editable, unsaved, saving, save, states, spacing, inHeader, t]);
}

/** One of several values of the text where the cursor is. */
function Choice(p: {
  label: string;
  className: string;
  value: string;
  options: readonly (readonly [value: string, name: string])[];
  onChoose(value: string): void;
}) {
  return (
    <NativeSelect
      aria-label={p.label}
      title={p.label}
      className={`h-7 py-0 text-sm ${p.className}`}
      value={p.value}
      onChange={(e) => p.onChoose(e.target.value)}
    >
      {p.options.some(([value]) => value === p.value) ? null : (
        <option value={p.value}>{p.value}</option>
      )}
      {p.options.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </NativeSelect>
  );
}

/** In points; the engine takes halves of them, as Word's files do. */
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
/** Word writes its own styles' names in lower case ("heading 1"). */
const titled = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** The paragraph's style, the font and its size, and the two colours. */
export function TextControls({ editor, t }: { editor: Editor; t: Translate }) {
  const { style, font, size } = JSON.parse(
    useEditorState(({ formatting: f }) =>
      JSON.stringify({
        style: f?.styleId ?? "",
        font: f?.fontFamily ?? "",
        size: f?.fontSizePt ? String(f.fontSizePt) : "",
      }),
    ),
  ) as { style: string; font: string; size: string };
  const fonts = useEditorState(() => [...editor.getAvailableFonts()].sort().join("\n"));
  const styles = useMemo(
    () =>
      editor
        .getDocumentStyles()
        .filter(
          (s) => s.type === "paragraph" && ((!s.hidden && !s.semiHidden) || s.styleId === style),
        )
        .map((s) => [s.styleId, titled(s.name)] as const),
    [editor, style],
  );
  const set = (slot: ChromeSlotId, value: unknown) =>
    act(editor, commandForSlotValue(slot, value));
  return (
    <>
      <Choice
        label={t("edit.style")}
        className="w-36"
        value={style}
        options={styles}
        onChoose={(id) => set("styles.style", id)}
      />
      <Choice
        label={t("edit.font")}
        className="w-36"
        value={font}
        options={fonts.split("\n").map((name) => [name, name] as const)}
        onChoose={(name) => set("font.family", name)}
      />
      <Choice
        label={t("edit.fontSize")}
        className="w-16"
        value={size}
        options={SIZES.map((n) => [String(n), String(n)] as const)}
        onChoose={(n) => set("font.size", Number(n) * 2)}
      />
      <Colors
        label={t("edit.color")}
        t={t}
        colors={TEXT_COLORS}
        sign={<span className="border-b-2 border-[#c00000] px-0.5 leading-4">A</span>}
        onChoose={(value) => set("text.color", value)}
      />
      <Colors
        label={t("edit.highlight")}
        t={t}
        colors={HIGHLIGHTS}
        sign={<span className="bg-[#ffff00] px-0.5 leading-4 text-black">A</span>}
        onChoose={(value) => set("text.highlight", value)}
      />
    </>
  );
}

/** A colour: its name, how it is shown, and what the engine takes. */
type Color = readonly [name: LabelKey, shown: string, value: string];
const TEXT_COLORS: readonly Color[] = [
  ["color.automatic", "", "auto"],
  ["color.black", "#000000", "#000000"],
  ["color.gray", "#7f7f7f", "#7f7f7f"],
  ["color.red", "#c00000", "#c00000"],
  ["color.orange", "#ed7d31", "#ed7d31"],
  ["color.green", "#548235", "#548235"],
  ["color.blue", "#2f5496", "#2f5496"],
  ["color.purple", "#7030a0", "#7030a0"],
];
/** Word knows its highlights by name only. */
const HIGHLIGHTS: readonly Color[] = [
  ["color.none", "", "none"],
  ["color.yellow", "#ffff00", "yellow"],
  ["color.green", "#00ff00", "green"],
  ["color.blue", "#00ffff", "cyan"],
  ["color.pink", "#ff00ff", "magenta"],
  ["color.gray", "#c0c0c0", "lightGray"],
];

function Colors(p: {
  label: string;
  t: Translate;
  colors: readonly Color[];
  sign: ReactNode;
  onChoose(value: string): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={p.label} title={p.label}>
          {p.sign}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="flex w-auto flex-col p-1"
        // the keys go back to the text, not to the button
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        {p.colors.map(([name, shown, value]) => (
          <Button
            key={name}
            variant="ghost"
            size="sm"
            className="justify-start gap-2"
            onClick={() => {
              setOpen(false);
              p.onChoose(value);
            }}
          >
            <span className="size-4 rounded-sm border" style={{ background: shown }} />
            {p.t(name)}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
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
