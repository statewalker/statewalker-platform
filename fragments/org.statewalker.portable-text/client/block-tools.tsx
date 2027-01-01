// What stands around the blocks while a note is written: the handle in the margin beside each (a drag
// moves it, a click opens its menu, the plus adds one after it), the bar over a selection, and the
// line where a dragged block lands. The special blocks (note, warning…) are drawn here too: their
// text is written in place, and their icon changes their kind.

import {
  type ContainerRenderProps,
  defineContainer,
  type Editor,
  type PortableTextBlock,
  useEditor,
  useEditorSelector,
} from "@portabletext/editor";
import { defineBehavior, effect, forward } from "@portabletext/editor/behaviors";
import {
  getFocusBlock,
  getSelectedBlocks,
  isSelectingEntireBlocks,
  isSelectionCollapsed,
  isSelectionExpanded,
} from "@portabletext/editor/selectors";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { cellOf } from "@statewalker/system.files/cells";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  addAfter,
  blockAt,
  deleteBlock,
  duplicate,
  KINDS,
  moveBlock,
  movedTo,
  type Path,
  setCell,
  TONES,
  toneOf,
  turnInto,
} from "./blocks.js";
import { IN_CALLOUT } from "./document.js";
import { t } from "./i18n.js";
import { str } from "./static.js";
import { Beside } from "./suggest.js";

/** The block menu that is open, and what opens one. */
export interface MenuAt {
  paths: readonly Path[];
  rect: DOMRect;
  /** Only what the blocks can be turned into. */
  kinds?: boolean;
}
export const BlockMenus = createContext<(at: MenuAt) => void>(() => undefined);

/** Where the blocks that are dragged would land. */
interface Landing {
  /** The block's path, as text. */
  at: string;
  edge: "start" | "end";
}
/** Of the one drag there is. */
let landing: Landing | undefined;
const lines = new Set<() => void>();
const land = (next: Landing | undefined) => {
  if (next?.at === landing?.at && next?.edge === landing?.edge) return;
  landing = next;
  for (const changed of lines) changed();
};
const watchLanding = (changed: () => void) => {
  lines.add(changed);
  return () => void lines.delete(changed);
};

/** Whole blocks that are dragged land before or after a block, never within its words, and as they
 * are: what nobody wrote again stays as it was in the file. A line says where. */
export const dragging = [
  ...(["drag.dragover", "drag.drop"] as const).map((on) =>
    defineBehavior({
      on: on as "drag.drop",
      guard: ({ snapshot, event }) => {
        const { dragOrigin, position } = event;
        if (!dragOrigin) return false;
        const from = (selection: typeof position.selection) => ({
          ...snapshot,
          context: { ...snapshot.context, selection },
        });
        const dragged = from(dragOrigin.selection);
        if (!isSelectionCollapsed(dragged) && !isSelectingEntireBlocks(dragged)) return false;
        const blocks = getSelectedBlocks(dragged);
        const over = getFocusBlock(from(position.selection));
        if (!over || !blocks.length) return false;
        const { value } = snapshot.context;
        const top = value.find((b) => b._key === (over.path[0] as { _key?: string })._key);
        // a special block takes text and code; a table, and anything else, stands as it is
        const within =
          top?._type === "callout" && blocks.every(({ node }) => IN_CALLOUT.has(node._type));
        const path = within ? (over.path as Path) : [{ _key: top?._key }];
        const at = JSON.stringify(path);
        const own = blocks.some((b) => at.startsWith(JSON.stringify(b.path).slice(0, -1)));
        return { blocks, path, landing: own ? undefined : { at, edge: position.block } };
      },
      actions: [
        ({ event }, { blocks, path, landing }) =>
          on === "drag.dragover"
            ? [effect(() => land(landing))]
            : [
                effect(() => land(undefined)),
                ...(landing ? movedTo(blocks, path, event.position.block) : []),
              ],
      ],
    }),
  ),
  ...(["drag.dragend", "drag.dragleave"] as const).map((on) =>
    defineBehavior({
      on: on as "drag.dragend",
      actions: [({ event }) => [effect(() => land(undefined)), forward(event)]],
    }),
  ),
];

/** The line where a dragged block lands. */
export function DropLine({ path }: { path: unknown }) {
  const at = JSON.stringify(path);
  const now = () => (landing?.at === at ? landing.edge : undefined);
  const edge = useSyncExternalStore(watchLanding, now, now);
  return edge ? <div contentEditable={false} className="sw-pt-drop" data-edge={edge} /> : null;
}

/** The handle of a block of the document. It is in the block's own element, by which the editor
 * knows what is dragged. */
export function BlockHandle({ path, reading }: { path: Path; reading: boolean }) {
  const editor = useEditor();
  const open = useContext(BlockMenus);
  if (reading || path.length !== 1) return null;
  return (
    <span contentEditable={false} className="sw-pt-handle">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("block.add", {}, "Add a block below")}
        title={t("block.add", {}, "Add a block below")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => addAfter(editor, path)}
      >
        <Icon name="plus" className="size-4" />
      </button>
      {/* a button starts no drag in Firefox */}
      {/* biome-ignore lint/a11y/useSemanticElements: see above */}
      <span
        role="button"
        tabIndex={-1}
        draggable
        data-block-menu=""
        aria-label={t("block.menu", {}, "Drag to move, click for more")}
        title={t("block.menu", {}, "Drag to move, click for more")}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.click();
        }}
        onClick={(e) => open({ paths: [path], rect: e.currentTarget.getBoundingClientRect() })}
      >
        <Icon name="grip-vertical" className="size-4" />
      </span>
    </span>
  );
}

interface Entry {
  id: string;
  label: string;
  icon: string;
  on?: boolean;
  run(): void;
}

/** What the menu of `block` offers, in groups. */
function entriesOf(
  editor: Editor,
  root: ParentNode | undefined,
  { paths, kinds }: MenuAt,
  block: PortableTextBlock,
): { label?: string; entries: Entry[] }[] {
  const path = paths.at(-1) as Path;
  const fields = block as { tone?: unknown; language?: unknown };
  const into = (k: { id: string; title: string; icon: string }, on = false): Entry => ({
    id: k.id,
    label: t(`tools.${k.id}`, {}, k.title),
    icon: k.icon,
    on,
    run: () => turnInto(editor, root, paths, k.id),
  });
  const turn =
    block._type === "block"
      ? KINDS.map((k) => into(k))
      : block._type === "callout"
        ? [
            ...TONES.map((tone) => into(tone, toneOf(str(fields.tone)) === tone)),
            into({ id: "paragraph", title: "Plain text", icon: "eraser" }),
          ]
        : [];
  const language = str(fields.language);
  const cell = block._type === "code" ? cellOf(language) : undefined;
  const ofCell: Entry[] = cell
    ? [
        {
          id: "pin",
          label: t("cells.pin", {}, "Keep the code in view"),
          icon: "pin",
          on: cell.echo,
          run: () => setCell(editor, path, language, { echo: !cell.echo }),
        },
        {
          id: "hidden",
          label: t("cells.hidden", {}, "Hide the result"),
          icon: "eye-off",
          on: cell.hidden,
          run: () => setCell(editor, path, language, { hidden: !cell.hidden }),
        },
      ]
    : [];
  const all: Entry[] = [
    {
      id: "move-up",
      label: t("tools.move-up", {}, "Move Up"),
      icon: "arrow-up",
      run: () => moveBlock(editor, path, "up"),
    },
    {
      id: "move-down",
      label: t("tools.move-down", {}, "Move Down"),
      icon: "arrow-down",
      run: () => moveBlock(editor, path, "down"),
    },
    {
      id: "duplicate",
      label: t("tools.duplicate", {}, "Duplicate"),
      icon: "copy-plus",
      run: () => duplicate(editor, path),
    },
    {
      id: "delete-block",
      label: t("tools.delete-block", {}, "Delete Block"),
      icon: "trash-2",
      run: () => deleteBlock(editor, path),
    },
  ];
  return [
    { entries: ofCell },
    ...(kinds ? [] : [{ entries: all }]),
    { label: t("block.turn", {}, "Turn into"), entries: turn },
  ].filter((group) => group.entries.length);
}

/** The menu of a block: the arrows, Enter and Escape work in it. */
export function BlockMenu({
  menu,
  root,
  close,
}: {
  menu: MenuAt;
  root: RefObject<HTMLElement | null>;
  close(): void;
}) {
  const editor = useEditor();
  const list = useRef<HTMLDivElement>(null);
  const path = menu.paths.at(-1);
  const block = path && blockAt(editor, path);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[role^=menuitem]")?.focus();
  }, []);
  // a block somebody else took away meanwhile
  useEffect(() => {
    if (!block) close();
  }, [block, close]);
  if (!block) return null;
  const groups = entriesOf(editor, root.current ?? undefined, menu, block);
  const back = () => {
    close();
    editor.send({ type: "focus" });
  };
  return (
    <Beside at={menu.rect} width={230}>
      <div
        ref={list}
        role="menu"
        tabIndex={-1}
        aria-label={t("block.actions", {}, "Block")}
        className="max-h-80 overflow-auto outline-none"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) close();
        }}
        onKeyDown={(e) => {
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")];
          const now = items.indexOf(document.activeElement as HTMLElement);
          const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
          if (step) items[(now + step + items.length) % items.length]?.focus();
          else if (e.key === "Escape") back();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {groups.map(({ label, entries }) => (
          // biome-ignore lint/a11y/useSemanticElements: a group of a menu
          <div
            key={label ?? entries[0]?.id}
            role="group"
            aria-label={label}
            className="border-b py-1 last:border-b-0"
          >
            {label ? <div className="px-2 py-1 text-muted-foreground text-xs">{label}</div> : null}
            {entries.map((entry) => (
              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: checked only where it is a checkbox
              <button
                key={entry.id}
                type="button"
                role={entry.on === undefined ? "menuitem" : "menuitemcheckbox"}
                aria-checked={entry.on}
                data-entry={entry.id}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-start outline-none hover:bg-accent focus:bg-accent focus:text-accent-foreground"
                onClick={() => {
                  back();
                  entry.run();
                }}
              >
                <Icon name={entry.icon} className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1 truncate">{entry.label}</span>
                {entry.on ? <Icon name="check" className="size-4 shrink-0" /> : null}
              </button>
            ))}
          </div>
        ))}
      </div>
    </Beside>
  );
}

const IN_BAR = ["bold", "italic", "strikethrough", "code", "link"];

/** The bar over words selected in the text: their marks, a link, and what their blocks can be
 * turned into. Its buttons are the page's own tools. */
export function SelectionBar({
  tools,
  root,
}: {
  tools: readonly EditorTool[];
  root: RefObject<HTMLElement | null>;
}) {
  const editor = useEditor();
  const open = useContext(BlockMenus);
  const some = useEditorSelector(editor, isSelectionExpanded);
  // moves with the selection
  const selection = useEditorSelector(editor, (s) => s.context.selection);
  const [rect, setRect] = useState<DOMRect>();
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    const down = () => setPressed(true);
    const up = () => setPressed(false);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, []);
  useEffect(() => {
    const place = () => {
      const now = window.getSelection();
      const range = now?.rangeCount ? now.getRangeAt(0) : undefined;
      const at = range?.getBoundingClientRect?.();
      const own =
        !!selection &&
        some &&
        !!at?.width &&
        !!root.current?.contains(now?.anchorNode ?? null) &&
        // words, not a whole code block or a picture
        !!now?.toString().trim() &&
        !(
          now?.anchorNode instanceof Element ? now.anchorNode : now?.anchorNode?.parentElement
        )?.closest(".cm-editor");
      setRect(own ? at : undefined);
    };
    // once the page has drawn the selection
    const frame = requestAnimationFrame(place);
    const scrolled = () => setRect(undefined);
    document.addEventListener("scroll", scrolled, true);
    // code that closes above moves the words
    const text = root.current?.querySelector(".sw-pt");
    const moved = new ResizeObserver(place);
    if (text) moved.observe(text);
    return () => {
      moved.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [some, selection, root]);
  if (!rect || pressed || !some) return null;
  const shown = IN_BAR.flatMap((id) => tools.find((tool) => tool.id === id) ?? []);
  const labelOf = ({ label }: EditorTool) =>
    typeof label === "string" ? label : t(label[0], {}, label[1]);
  const turn = (at: DOMRect) => {
    const paths = getSelectedBlocks(editor.getSnapshot()).map((b) => b.path as Path);
    open({ paths, rect: at, kinds: true });
  };
  return (
    <Beside at={rect} width={236} above>
      <div
        role="toolbar"
        aria-label={t("bar.label", {}, "Selected text")}
        data-testid="pt-selection-bar"
        className="flex items-center gap-0.5"
      >
        {shown.map((tool) => (
          <Button
            key={tool.id}
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 aria-pressed:bg-accent"
            aria-label={labelOf(tool)}
            aria-pressed={!!tool.pressed}
            title={[labelOf(tool), tool.key].filter(Boolean).join(" · ")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void tool.run?.()}
          >
            <Icon name={tool.icon ?? "file"} className="size-4" />
          </Button>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ms-auto h-7 px-2"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => turn(e.currentTarget.getBoundingClientRect())}
        >
          {t("block.turn", {}, "Turn into")}
        </Button>
      </div>
    </Beside>
  );
}

/** A special block: its kind on its first line, its text written in place. */
function Callout({ attributes, children, node, path, readOnly }: ContainerRenderProps) {
  const open = useContext(BlockMenus);
  const word = str(node.tone);
  const tone = toneOf(word);
  const known = word.toLowerCase() === tone.id;
  // `[!INFO]` keeps its own word
  const title = known
    ? t(`tools.${tone.id}`, {}, tone.title)
    : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  const label: ReactNode = (
    <>
      <Icon name={tone.icon} className="size-4" /> {title}
    </>
  );
  return (
    <div {...attributes} className="sw-callout sw-pt-callout" data-tone={tone.id}>
      <BlockHandle path={path} reading={readOnly} />
      <DropLine path={path} />
      <div contentEditable={false} className="sw-callout-title">
        {readOnly ? (
          label
        ) : (
          <button
            type="button"
            title={t("callout.kind", {}, "Change the kind of block")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) =>
              open({ paths: [path], rect: e.currentTarget.getBoundingClientRect(), kinds: true })
            }
          >
            {label}
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

export const callout = defineContainer({
  type: "callout",
  arrayField: "content",
  render: (props) => <Callout {...props} />,
});
