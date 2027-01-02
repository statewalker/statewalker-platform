// The editor's tools, given to its page (`context.tools`): buttons of the toolbox under the menu
// bar and entries of its menus. The keys are handled here while the text is typed in, by the page
// elsewhere in the view. Their titles are the workbench's texts.
import { useEditor, useEditorSelector } from "@portabletext/editor";
import {
  getActiveAnnotations,
  getActiveListItem,
  getActiveStyle,
  isActiveDecorator,
} from "@portabletext/editor/selectors";
import type { EditorTool, InstanceContext } from "@statewalker/core.sdk/client";
import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import {
  BLOCKS,
  deleteBlock,
  duplicate,
  insertBlock,
  moveBlock,
  type Path,
  pathAtCursor,
  startTyped,
} from "./blocks.js";
import type { CellsState } from "./cells/page.js";

const MARKS = [
  { name: "strong", id: "bold", title: "Bold", icon: "bold", key: "Ctrl+B" },
  { name: "em", id: "italic", title: "Italic", icon: "italic", key: "Ctrl+I" },
  {
    name: "strike-through",
    id: "strikethrough",
    title: "Strikethrough",
    icon: "strikethrough",
    key: "Ctrl+Shift+X",
  },
  // Ctrl+E is the reading view's, as in Obsidian
  { name: "code", id: "code", title: "Code", icon: "code", key: "Ctrl+Shift+E" },
] as const;

export const STYLES = [
  { name: "normal", id: "paragraph", title: "Paragraph", key: "Ctrl+Alt+0" },
  { name: "h1", id: "heading-1", title: "Heading 1", key: "Ctrl+Alt+1" },
  { name: "h2", id: "heading-2", title: "Heading 2", key: "Ctrl+Alt+2" },
  { name: "h3", id: "heading-3", title: "Heading 3", key: "Ctrl+Alt+3" },
  { name: "h4", id: "heading-4", title: "Heading 4", key: "Ctrl+Alt+4" },
  { name: "h5", id: "heading-5", title: "Heading 5", key: "Ctrl+Alt+5" },
  { name: "h6", id: "heading-6", title: "Heading 6", key: "Ctrl+Alt+6" },
] as const;

export const LISTS = [
  { name: "bullet", id: "bulleted-list", title: "Bulleted List", icon: "list" },
  { name: "number", id: "numbered-list", title: "Numbered List", icon: "list-ordered" },
  { name: "task", id: "task-list", title: "Task List", icon: "list-checks" },
] as const;

/** Where a block has no handle beside it (./styles.css): its tools are among the others. */
const narrow = () => globalThis.matchMedia?.("(pointer: coarse), (max-width: 640px)");
const noHandle = () => !!narrow()?.matches;
const onRoom = (listener: () => void) => {
  const query = narrow();
  query?.addEventListener?.("change", listener);
  return () => query?.removeEventListener?.("change", listener);
};

const apple = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");

/** Whether a key press is `key` ("Ctrl+Shift+E", Ctrl being ⌘ on a Mac). */
export function isKey(
  key: string,
  e: Pick<KeyboardEvent, "key" | "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">,
): boolean {
  const parts = key.split("+");
  const name = (parts.pop() ?? "").toLowerCase();
  const [mod, other] = apple() ? [e.metaKey, e.ctrlKey] : [e.ctrlKey, e.metaKey];
  return (
    mod === parts.includes("Ctrl") &&
    !other &&
    e.shiftKey === parts.includes("Shift") &&
    e.altKey === parts.includes("Alt") &&
    // its place on the keyboard too, where it types none of a to z (a Cyrillic keyboard, Alt on a
    // Mac): on Dvorak, Ctrl+C is where Ctrl+I is
    (e.key.toLowerCase() === name ||
      (!/^[a-z]$/i.test(e.key) && e.code.toLowerCase() === `key${name}`) ||
      e.code.toLowerCase() === `digit${name}`)
  );
}

/** Runs the tool of a key pressed in the text, or in a field of the note, where only those of the
 * whole note act; false when there is none. */
export interface Keys {
  press?(e: KeyboardEvent, where: "text" | "field"): boolean;
}

/** Gives the page the tools, again as the cursor moves: what is on at the cursor is pressed. */
export function PageTools({
  context,
  reading,
  setReading,
  addProperty,
  editLink,
  openBlock,
  openLink,
  onSave,
  openSource,
  first,
  page,
  cells,
  codes,
  setCodes,
  keys,
  root,
  onTools,
}: {
  context: InstanceContext;
  reading: boolean;
  setReading(on: boolean): void;
  addProperty(): void;
  editLink(): void;
  /** Opens the tools of the block with the cursor. */
  openBlock(): void;
  /** Follows the link that the cursor is in. */
  openLink(): void;
  onSave(): void;
  /** Opens the same file as its Markdown, where there is an editor of that. */
  openSource?: () => void;
  /** Whether Markdown files open in this editor, and what makes them; absent where there is no
   * other. */
  first?: { on: boolean; set(): void };
  /** Whether the page a build makes of the note is in view; absent where there is none. */
  page?: { on: boolean; set(on: boolean): void };
  /** The note's live cells, and whether their code is in view. */
  cells?: CellsState;
  codes: boolean;
  setCodes(on: boolean): void;
  keys: Keys;
  /** The editor's element. */
  root: RefObject<HTMLElement | null>;
  /** Hears the tools, as the page does. */
  onTools(tools: readonly EditorTool[]): void;
}) {
  const editor = useEditor();
  // one text, so that the tools are told again only when it changes
  const on = useEditorSelector(editor, (snapshot) =>
    [
      ...MARKS.filter((m) => isActiveDecorator(m.name)(snapshot)).map((m) => m.id),
      ...(getActiveAnnotations(snapshot).some((a) => a._type === "link") ? ["link"] : []),
      STYLES.find((s) => s.name === getActiveStyle(snapshot))?.id ??
        (getActiveStyle(snapshot) === "blockquote" ? "quote" : ""),
      LISTS.find((l) => l.name === getActiveListItem(snapshot))?.id ?? "",
    ].join(" "),
  );
  const now = useRef({
    setReading,
    addProperty,
    editLink,
    openBlock,
    openLink,
    onSave,
    openSource,
    setCodes,
    root,
    first,
    page,
  });
  now.current = {
    setReading,
    addProperty,
    editLink,
    openBlock,
    openLink,
    onSave,
    openSource,
    setCodes,
    root,
    first,
    page,
  };
  const touch = useSyncExternalStore(onRoom, noHandle, () => false);
  const opensFirst = first?.on;
  const beside = page?.on;
  useEffect(() => {
    const active = new Set(on.split(" "));
    const act = (run: () => void) => () => {
      run();
      editor.send({ type: "focus" });
    };
    const view: EditorTool = {
      id: "reading",
      label: ["tools.reading", "Reading View"],
      icon: "book-open",
      group: "reading",
      menu: "view",
      key: "Ctrl+E",
      pressed: reading,
      run: () => now.current.setReading(!reading),
    };
    const writing: EditorTool[] = [
      {
        id: "undo",
        label: ["tools.undo", "Undo"],
        icon: "undo-2",
        group: "undo",
        menu: "edit",
        key: "Ctrl+Z",
        run: act(() => editor.send({ type: "history.undo" })),
      },
      {
        id: "redo",
        label: ["tools.redo", "Redo"],
        icon: "redo-2",
        group: "undo",
        menu: "edit",
        key: "Ctrl+Shift+Z",
        run: act(() => editor.send({ type: "history.redo" })),
      },
      ...(touch
        ? [
            {
              id: "of-paragraph",
              label: ["tools.ofParagraph", "Paragraph Tools"],
              icon: "grip-vertical",
              group: "undo",
              run: () => now.current.openBlock(),
            } satisfies EditorTool,
          ]
        : []),
      ...MARKS.map(
        (mark): EditorTool => ({
          id: mark.id,
          label: [`tools.${mark.id}`, mark.title],
          icon: mark.icon,
          group: "marks",
          menu: "format",
          key: mark.key,
          pressed: active.has(mark.id),
          run: act(() => editor.send({ type: "decorator.toggle", decorator: mark.name })),
        }),
      ),
      {
        id: "link",
        label: ["tools.link", "Link"],
        icon: "link",
        group: "marks",
        menu: "format",
        key: "Ctrl+K",
        pressed: active.has("link"),
        run: () => now.current.editLink(),
      },
      ...(active.has("link")
        ? [
            {
              id: "open-link",
              label: ["tools.open-link", "Open Link"] as const,
              group: "marks",
              menu: "format",
              menuOnly: true,
              key: "Ctrl+Enter",
              run: () => now.current.openLink(),
            },
          ]
        : []),
      ...STYLES.map(
        (style): EditorTool => ({
          id: style.id,
          label: [`tools.${style.id}`, style.title],
          group: "styles",
          menu: "format",
          menuOnly: true,
          key: style.key,
          pressed: active.has(style.id) && !(style.id === "paragraph" && active.has("quote")),
          run: act(() => editor.send({ type: "style.toggle", style: style.name })),
        }),
      ),
      ...LISTS.map(
        (list): EditorTool => ({
          id: list.id,
          label: [`tools.${list.id}`, list.title],
          icon: list.icon,
          group: "lists",
          menu: "format",
          pressed: active.has(list.id),
          run: act(() => editor.send({ type: "list item.toggle", listItem: list.name })),
        }),
      ),
      {
        id: "quote",
        label: ["tools.quote", "Quote"],
        icon: "quote",
        group: "lists",
        menu: "format",
        key: "Ctrl+Alt+Q",
        pressed: active.has("quote"),
        run: act(() => editor.send({ type: "style.toggle", style: "blockquote" })),
      },
      ...BLOCKS.map(
        ({ id, title, icon, make, words }): EditorTool => ({
          id,
          label: [`tools.${id}`, title],
          icon,
          group: "insert",
          menu: "insert",
          // the toolbox has room for one special block: the others are in the menu
          menuOnly: !!words && !["note", "cell", "rule"].includes(id),
          run: () => insertBlock(editor, now.current.root.current ?? undefined, make()),
        }),
      ),
      ...(
        [
          ["move-up", "Move Up", "Alt+Shift+ArrowUp", (path) => moveBlock(editor, path, "up")],
          [
            "move-down",
            "Move Down",
            "Alt+Shift+ArrowDown",
            (path) => moveBlock(editor, path, "down"),
          ],
          ["duplicate", "Duplicate", "Ctrl+Shift+D", (path) => duplicate(editor, path)],
          ["delete-block", "Delete Block", undefined, (path) => deleteBlock(editor, path)],
        ] as [string, string, string | undefined, (path: Path) => void][]
      ).map(
        ([id, title, key, change]): EditorTool => ({
          id,
          label: [`tools.${id}`, title],
          group: "blocks",
          menu: "edit",
          menuOnly: true,
          ...(key ? { key } : {}),
          run: act(() => {
            const path = pathAtCursor(editor);
            if (path) change(path);
          }),
        }),
      ),
      {
        id: "picture",
        label: ["tools.picture", "Picture…"],
        icon: "image",
        group: "insert",
        menu: "insert",
        // as one types it: the project's pictures are listed there
        run: act(() => startTyped(editor, "![")),
      },
      {
        id: "link-to",
        label: ["tools.link-to", "Link to a Note or File…"],
        icon: "link",
        group: "insert",
        menu: "insert",
        menuOnly: true,
        run: act(() => startTyped(editor, "[[")),
      },
      {
        id: "property",
        label: ["tools.property", "Property"],
        icon: "list-tree",
        group: "insert",
        menu: "insert",
        menuOnly: true,
        run: () => now.current.addProperty(),
      },
    ];
    const save: EditorTool = {
      id: "save",
      label: ["tools.save", "Save"],
      icon: "save",
      group: "save",
      menu: "file",
      key: "Ctrl+S",
      run: () => now.current.onSave(),
    };
    const source: EditorTool[] = openSource
      ? [
          {
            id: "markdown-text",
            label: ["tools.markdown-text", "Markdown Text"],
            icon: "code",
            group: "reading",
            menu: "view",
            run: () => now.current.openSource?.(),
          },
        ]
      : [];
    const whole: EditorTool[] = [
      ...(beside !== undefined
        ? [
            {
              id: "page",
              label: ["tools.page", "Page Beside"] as const,
              icon: "columns-2",
              group: "reading",
              menu: "view",
              pressed: beside,
              run: () => now.current.page?.set(!beside),
            },
          ]
        : []),
      ...source,
      ...(opensFirst !== undefined
        ? [
            {
              id: "default-editor",
              label: ["tools.default-editor", "Default Markdown Editor"] as const,
              group: "reading",
              menu: "view",
              menuOnly: true,
              pressed: opensFirst,
              run: () => now.current.first?.set(),
            },
          ]
        : []),
    ];
    const ofCells: EditorTool[] = [
      ...(cells?.waiting
        ? [
            {
              id: "cells-run",
              label: ["tools.cells-run", "Run Cells"] as const,
              icon: "play",
              group: "cells",
              menu: "view",
              run: cells.allow,
            },
          ]
        : []),
      ...(cells?.some
        ? [
            {
              id: "cells-code",
              label: ["tools.cells-code", "Code of Cells"] as const,
              icon: "code-xml",
              group: "cells",
              menu: "view",
              menuOnly: true,
              pressed: codes,
              run: () => now.current.setCodes(!codes),
            },
          ]
        : []),
    ];
    const tools = reading
      ? [view, ...whole, ...ofCells]
      : [save, ...writing, view, ...whole, ...ofCells];
    // Undo and Redo are the editor's own keys
    const pressed = tools.filter((tool) => tool.key && tool.group !== "undo");
    keys.press = (e, where) => {
      const tool = pressed.find((x) => isKey(x.key as string, e));
      if (where === "field" && tool !== save && tool !== view) return false;
      if (tool) tool.run?.();
      return !!tool;
    };
    // one who only reads has nothing to change or save
    onTools(tools);
    context.tools?.(context.reading ? tools.filter((tool) => tool.group === "cells") : tools);
  }, [editor, context, keys, on, reading, cells, codes, touch, opensFirst, beside, onTools]);
  return null;
}
