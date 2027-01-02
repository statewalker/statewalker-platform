// What is done to whole blocks of a note, from the menu beside a block, the bar over a selection, the
// page's tools and what is typed: insert one, turn it into another, move it, copy it, take it away.
// Each is one step for Undo.

import type { Editor, PortableTextBlock } from "@portabletext/editor";
import { defineBehavior, effect, raise } from "@portabletext/editor/behaviors";
import { saidCell } from "@statewalker/system.files/cells";
import { IN_CALLOUT } from "./document.js";
import { table } from "./table.js";

/** The kinds of special block, by the word Markdown names them with. */
export const TONES = [
  { id: "note", title: "Note", icon: "info", words: "info information" },
  { id: "tip", title: "Tip", icon: "check", words: "hint success" },
  { id: "important", title: "Important", icon: "message-square", words: "callout" },
  { id: "warning", title: "Warning", icon: "alert", words: "attention" },
  { id: "caution", title: "Caution", icon: "octagon-x", words: "danger error" },
] as const;

/** A tone's kind; another word in the file (`[!INFO]`) is a note of its own name. */
export const toneOf = (word: string) =>
  TONES.find((tone) => tone.id === word.toLowerCase()) ?? TONES[0];

/** A block's place: its key, or the path to it inside a special block. */
export type Path = readonly unknown[];
type BehaviorEvent = Parameters<typeof raise>[0];
type Events = readonly BehaviorEvent[];

let made = 0;
/** A key no block of a file has: a new block is found by it once it is drawn. */
const newKey = () => `n${(++made).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A copy with keys of its own, all through it. */
function fresh<T>(value: T): T {
  const names = new Map<string, string>();
  const copy = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(copy);
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(
      Object.entries(item).map(([name, entry]) => {
        if (name !== "_key") return [name, copy(entry)];
        const key = newKey();
        names.set(String(entry), key);
        return [name, key];
      }),
    );
  };
  // a link of a word is named by its key
  const renamed = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(renamed);
    if (!item || typeof item !== "object") return item;
    return Object.fromEntries(
      Object.entries(item).map(([name, entry]) =>
        name === "marks" && Array.isArray(entry)
          ? [name, entry.map((mark) => names.get(String(mark)) ?? mark)]
          : [name, renamed(entry)],
      ),
    );
  };
  return renamed(copy(value)) as T;
}

const paragraph = (text = ""): PortableTextBlock => ({
  _type: "block",
  _key: newKey(),
  style: "normal",
  markDefs: [],
  children: [{ _type: "span", _key: newKey(), text, marks: [] }],
});
const code = (language: string, text = ""): PortableTextBlock => ({
  _type: "code",
  _key: newKey(),
  language,
  code: text,
});
const callout = (
  tone: string,
  content: PortableTextBlock[] = [paragraph()],
): PortableTextBlock => ({
  _type: "callout",
  _key: newKey(),
  tone: tone.toUpperCase(),
  content,
});

/** What can be inserted. */
export const BLOCKS: readonly {
  id: string;
  title: string;
  icon: string;
  /** Other words it is found by. */
  words?: string;
  make(): PortableTextBlock;
}[] = [
  {
    id: "table",
    title: "Table",
    icon: "table",
    make: () =>
      fresh(table.createBlock({ rows: 3, columns: 2, headerRows: 1 })) as PortableTextBlock,
  },
  { id: "code-block", title: "Code Block", icon: "code-xml", make: () => code("") },
  {
    id: "cell",
    title: "Live Cell",
    icon: "play",
    words: "javascript notebook run",
    make: () => code("js cell"),
  },
  {
    id: "rule",
    title: "Horizontal Rule",
    icon: "minus",
    words: "divider line",
    make: () => ({ _type: "horizontal-rule", _key: newKey() }),
  },
  ...TONES.map(({ id, title, icon, words }) => ({
    id,
    title,
    icon,
    words: `${words} special block`,
    make: () => callout(id),
  })),
];

/** What a block of text can be turned into. */
export const KINDS = [
  { id: "paragraph", title: "Paragraph", icon: "file-type" },
  { id: "heading-1", title: "Heading 1", icon: "file-type" },
  { id: "heading-2", title: "Heading 2", icon: "file-type" },
  { id: "heading-3", title: "Heading 3", icon: "file-type" },
  { id: "bulleted-list", title: "Bulleted List", icon: "list" },
  { id: "numbered-list", title: "Numbered List", icon: "list-ordered" },
  { id: "task-list", title: "Task List", icon: "list-checks" },
  { id: "quote", title: "Quote", icon: "quote" },
  { id: "code-block", title: "Code Block", icon: "code-xml" },
  ...TONES.map(({ id, title, icon }) => ({ id: id as string, title: title as string, icon })),
] as const;

const TEXT: Record<string, object> = {
  paragraph: { style: "normal" },
  "heading-1": { style: "h1" },
  "heading-2": { style: "h2" },
  "heading-3": { style: "h3" },
  "bulleted-list": { style: "normal", listItem: "bullet", level: 1 },
  "numbered-list": { style: "normal", listItem: "number", level: 1 },
  "task-list": { style: "normal", listItem: "task", level: 1, checked: false },
  quote: { style: "blockquote" },
};

const textOf = (block: PortableTextBlock) =>
  (Array.isArray(block.children) ? (block.children as { text?: unknown }[]) : [])
    .map((child) => (typeof child.text === "string" ? child.text : ""))
    .join("");

/** The whole of the block at `path`, as a selection. */
const whole = (path: Path) => {
  const point = { path: [...path], offset: 0 };
  return { anchor: point, focus: point } as never;
};
const at = (path: Path) => [...path] as never;
const insertAfter = (path: Path, block: PortableTextBlock, select: "start" | "end" | "none") =>
  ({
    type: "insert.block",
    block,
    placement: "after",
    select,
    at: whole(path),
  }) as BehaviorEvent;
const remove = (path: Path) => ({ type: "delete.block", at: at(path) }) as BehaviorEvent;

/** Several changes as one step. */
const STEP = "custom.sw.step";
export const step = defineBehavior<{ events: Events }>({
  on: STEP,
  actions: [({ event }) => (event as unknown as { events: Events }).events.map((e) => raise(e))],
});
const send = (editor: Editor, events: Events) => {
  if (events.length) editor.send({ type: STEP, events } as never);
};

/** The block under `path` in the document. */
export function blockAt(editor: Editor, path: Path): PortableTextBlock | undefined {
  let found: unknown = editor.getSnapshot().context.value;
  for (const part of path)
    found =
      typeof part === "string"
        ? (found as Record<string, unknown> | undefined)?.[part]
        : (found as { _key?: string }[] | undefined)?.find?.(
            (item) => item._key === (part as { _key?: string })._key,
          );
  return found as PortableTextBlock | undefined;
}

/** The keyed path of the block of the document the cursor is in. */
export function pathAtCursor(editor: Editor): Path | undefined {
  const first = editor.getSnapshot().context.selection?.focus.path[0];
  return first && typeof first === "object" ? [first] : undefined;
}

/** Gives the keys to the code of the block `key`, at one of its lines, once it is drawn. */
export function focusCode(root: ParentNode | undefined, key: string, line?: number) {
  let tries = 0;
  const look = () => {
    const field = root?.querySelector<HTMLElement>(
      `[data-code-of="${CSS.escape(key)}"] .cm-content`,
    );
    if (!field) return void (tries++ < 10 && requestAnimationFrame(look));
    field.focus();
    if (line) {
      const at = field.querySelectorAll(".cm-line")[line - 1];
      if (at) getSelection()?.collapse(at, 0);
      at?.scrollIntoView({ block: "center" });
    }
  };
  requestAnimationFrame(look);
}

/** The events that insert `block` where the cursor is: in the place of an empty paragraph, else
 * after its block; after the special block or the table around it for what cannot stand in there. */
export function inserting(
  value: readonly PortableTextBlock[],
  focus: Path | undefined,
  block: PortableTextBlock,
): Events {
  const holder = value.find((b) => b._key === (focus?.[0] as { _key?: string })?._key);
  const nested = (focus?.length ?? 0) > 3;
  const inside = nested && holder?._type === "callout" && IN_CALLOUT.has(block._type);
  if (!nested || inside || !focus)
    return [{ type: "insert.block", block, placement: "auto", select: "start" } as BehaviorEvent];
  return [insertAfter(focus.slice(0, 1), block, "start")];
}

/** Inserts `block` where the cursor is, and goes into it. */
export function insertBlock(
  editor: Editor,
  root: ParentNode | undefined,
  block: PortableTextBlock,
) {
  const { value, selection } = editor.getSnapshot().context;
  editor.send({ type: "focus" });
  send(editor, inserting(value, selection?.focus.path as Path | undefined, block));
  if (block._type === "code") focusCode(root, block._key);
}

/** An empty paragraph after the block at `path`, or the block itself when it is one, where `/` lists
 * what to insert. */
export function addAfter(editor: Editor, path: Path) {
  const block = blockAt(editor, path);
  editor.send({ type: "focus" });
  if (block?._type === "block" && !textOf(block)) {
    const child = (block.children as { _key: string }[])[0]?._key;
    const point = { path: [...path, "children", { _key: child }], offset: 0 };
    editor.send({ type: "select", at: { anchor: point, focus: point } as never });
  } else send(editor, [insertAfter(path, paragraph(), "start")]);
  editor.send({ type: "insert.text", text: "/" });
}

/** The heading that is the page's last block. */
const lastHeading = (value: readonly PortableTextBlock[]) => {
  const last = value.at(-1);
  return last && /^h\d$/.test(String(last.style)) && textOf(last) ? last : undefined;
};

/** Puts the cursor under the heading that is all there is in the page (a note just made): what is
 * typed first is its text, not its name. Answers whether it did. */
export function startUnder(editor: Editor): boolean {
  const { value } = editor.getSnapshot().context;
  const heading = value.length === 1 ? lastHeading(value) : undefined;
  if (heading) send(editor, [insertAfter([{ _key: heading._key }], paragraph(), "start")]);
  return !!heading;
}

/** Turns the blocks at `paths`, beside one another and in the document's order, into `kind`; asked
 * at `from`, whose own kinds count when it is a special block. */
export function turnInto(
  editor: Editor,
  root: ParentNode | undefined,
  paths: readonly Path[],
  kind: string,
  from: Path | undefined = paths.at(-1),
) {
  if (from && blockAt(editor, from)?._type === "callout") return ofCallout(editor, from, kind);
  const found = paths.flatMap((path) => {
    const block = blockAt(editor, path);
    return block ? [{ path, block }] : [];
  });
  const last = found.at(-1);
  if (!last) return;
  const texts = found.filter((f) => f.block._type === "block");
  const text = TEXT[kind];
  if (text)
    return send(
      editor,
      texts.flatMap(({ path }) => [
        { type: "block.unset", at: at(path), props: ["listItem", "level", "checked"] },
        { type: "block.set", at: at(path), props: text },
      ]) as unknown as Events,
    );
  // what the new kind can't hold stays where it is, between what becomes one each side of it
  const asCode = kind === "code-block";
  const held = ({ block: b }: (typeof found)[number]) =>
    asCode ? isText(b) : IN_CALLOUT.has(b._type);
  const runs: (typeof found)[] = [];
  let open = false;
  for (const one of found) {
    const holds = held(one);
    if (holds && open) runs.at(-1)?.push(one);
    else if (holds) runs.push([one]);
    open = holds;
  }
  const made = runs.map((run) => ({
    run,
    next: asCode
      ? code("", run.map((f) => textOf(f.block)).join("\n"))
      : callout(
          kind,
          run.map((f) => fresh(f.block)),
        ),
  }));
  const end = made.at(-1);
  if (!end) return;
  send(
    editor,
    made.flatMap(({ run, next }) => [
      insertAfter((run.at(-1) ?? last).path, next, next === end.next ? "start" : "none"),
      ...run.map((f) => remove(f.path)),
    ]),
  );
  if (end.next._type === "code") focusCode(root, end.next._key);
}

/** Whether a block is words alone: one with a picture among them is not. */
const isText = (block: PortableTextBlock) =>
  block._type === "block" &&
  (block.children as { text?: unknown }[]).every((child) => typeof child.text === "string");

/** Another tone, or what the special block holds without it (`paragraph`). */
function ofCallout(editor: Editor, path: Path, kind: string) {
  if (TONES.some((tone) => tone.id === kind))
    return send(editor, [
      { type: "block.set", at: at(path), props: { tone: kind.toUpperCase() } } as BehaviorEvent,
    ]);
  const { content = [] } = blockAt(editor, path) as unknown as { content?: PortableTextBlock[] };
  send(editor, [
    ...[...content].reverse().map((b) => insertAfter(path, fresh(b), "none")),
    remove(path),
  ]);
}

export function moveBlock(editor: Editor, path: Path, to: "up" | "down") {
  send(editor, [{ type: `move.block ${to}`, at: at(path) } as BehaviorEvent]);
}
/** What puts `blocks` before or after the block at `path`, as they are; one step for Undo. */
export const movedTo = (
  blocks: readonly { node: unknown; path: unknown }[],
  path: Path,
  edge: "start" | "end",
) => {
  // each goes right beside the block: the last one first after it
  const order = edge === "end" ? blocks.toReversed() : blocks;
  const events = [
    ...blocks.map((block) => ({ type: "unset", at: block.path })),
    ...order.map(({ node }) => ({
      type: "insert",
      at: path,
      value: node,
      position: edge === "end" ? "after" : "before",
    })),
  ];
  return [raise({ type: STEP, events } as never)];
};
export function duplicate(editor: Editor, path: Path) {
  const block = blockAt(editor, path);
  if (block) send(editor, [insertAfter(path, fresh(block), "start")]);
}
export function deleteBlock(editor: Editor, path: Path) {
  send(editor, [remove(path)]);
}
/** Pins a cell's code or not, hides its result or not. */
export function setCell(
  editor: Editor,
  path: Path,
  language: string,
  now: Parameters<typeof saidCell>[1],
) {
  editor.send({
    type: "block.set",
    at: at(path),
    props: { language: saidCell(language, now) },
  });
}

/** Puts the cursor on an empty line at the end, a new one after what is no text. */
export function writeAtEnd(editor: Editor) {
  const last = editor.getSnapshot().context.value.at(-1);
  if (!last || last._type === "block") return;
  editor.send({ type: "focus" });
  editor.send(insertAfter([{ _key: last._key }], paragraph(), "start") as never);
}

// ---- while typing ----

const isEmpty = (block: PortableTextBlock) =>
  block._type === "block" && !textOf(block) && (block.children as unknown[]).length < 2;

/** Where the cursor is, when nothing is selected: its text block, and the special block around it. */
function placeOf(snapshot: ReturnType<Editor["getSnapshot"]>) {
  const { value, selection } = snapshot.context;
  if (!selection) return undefined;
  const { anchor, focus } = selection;
  if (anchor.offset !== focus.offset || JSON.stringify(anchor.path) !== JSON.stringify(focus.path))
    return undefined;
  const { path, offset } = focus;
  const top = value.find((b) => b._key === (path[0] as { _key?: string })?._key);
  if (!top) return undefined;
  if (top._type === "block")
    return { top, block: top, path: path.slice(0, 1), offset, child: path[2] };
  if (top._type !== "callout" || path.length !== 5) return undefined;
  const { content } = top as unknown as { content: PortableTextBlock[] };
  const block = content.find((b) => b._key === (path[2] as { _key?: string })?._key);
  return block && { top, block, content, path: path.slice(0, 3), offset, child: path[4] };
}

/** The block selected as a whole: one that is no text. */
function selectedObject(snapshot: ReturnType<Editor["getSnapshot"]>) {
  const { value, selection } = snapshot.context;
  const path = selection?.focus.path ?? [];
  if (path.length !== 1 || selection?.anchor.path.length !== 1) return undefined;
  const key = (path[0] as { _key?: string })._key;
  if ((selection.anchor.path[0] as { _key?: string })._key !== key) return undefined;
  return value.find((b) => b._key === key && b._type !== "block");
}

/** The behaviours of what is typed: "```js" and Enter make a code block, `[!NOTE]` in a quote and
 * Enter a special block; Enter in an empty last line leaves a special block, and Backspace in an
 * empty one takes it away. `[ ] ` makes a task. Enter on a selected code block goes into its code, and
 * the arrow down, or a letter, from a last block that is no text to a new line under it, as a click under a last
 * heading does. */
export const typing = (root: () => ParentNode | undefined) => [
  step,
  defineBehavior({
    on: "insert.break",
    guard: ({ snapshot }) => {
      const top = selectedObject(snapshot);
      return top?._type === "code" && { key: top._key };
    },
    actions: [(_, { key }: { key: string }) => [effect(() => focusCode(root(), key))]],
  }),
  defineBehavior({
    on: "keyboard.keydown",
    guard: ({ snapshot, event }) => {
      const { key, shiftKey, altKey, ctrlKey, metaKey } = event.originEvent;
      if (key !== "ArrowDown" || shiftKey || altKey || ctrlKey || metaKey) return false;
      const top = selectedObject(snapshot);
      return !!top && top === snapshot.context.value.at(-1) && { path: [{ _key: top._key }] };
    },
    actions: [(_, { path }: { path: Path }) => [raise(insertAfter(path, paragraph(), "start"))]],
  }),
  // a click on the empty page under a last heading starts a line there, as under a table
  defineBehavior({
    on: "mouse.click",
    guard: ({ snapshot, event }) => {
      const { readOnly, selection, value } = snapshot.context;
      const { position } = event;
      if (readOnly || !position.isEditor || position.block !== "end") return false;
      if (selection && JSON.stringify(selection.anchor) !== JSON.stringify(selection.focus))
        return false;
      const last = lastHeading(value);
      const at = position.selection.focus.path[0] as { _key?: string } | undefined;
      return !!last && at?._key === last._key && { path: [{ _key: last._key }] };
    },
    actions: [(_, { path }: { path: Path }) => [raise(insertAfter(path, paragraph(), "start"))]],
  }),
  // a letter on a selected last block that is no text (Ctrl+End, in a page that ends with a chart):
  // it starts a new line under it, unless it is typed in a field of that block
  defineBehavior({
    on: "keyboard.keydown",
    guard: ({ snapshot, event }) => {
      const { key, altKey, ctrlKey, metaKey } = event.originEvent;
      if ([...key].length !== 1 || key === " " || altKey || ctrlKey || metaKey) return false;
      if (!document.activeElement?.matches("[data-slate-editor]")) return false;
      const top = selectedObject(snapshot);
      if (!top || top !== snapshot.context.value.at(-1)) return false;
      return { path: [{ _key: top._key }], key };
    },
    actions: [
      (_, { path, key }: { path: Path; key: string }) => [
        raise(insertAfter(path, paragraph(key), "end")),
      ],
    ],
  }),
  defineBehavior({
    on: "insert.break",
    guard: ({ snapshot }) => {
      const place = placeOf(snapshot);
      if (!place || place.block.listItem) return false;
      const { top, block, content, path } = place;
      const text = textOf(block);
      const fence = /^```\s*([^`]*)$/.exec(text)?.[1];
      if (fence !== undefined) {
        const next = code(fence.trim());
        return { events: [insertAfter(path, next, "start"), remove(path)], key: next._key };
      }
      const tone = /^\[!([a-z]+)\]\s*$/i.exec(text)?.[1];
      if (tone && !content && block.style === "blockquote")
        return { events: [insertAfter(path, callout(tone), "start"), remove(path)] };
      if (!content || content.length < 2 || !isEmpty(block) || content.at(-1) !== block)
        return false;
      return {
        events: [remove(path), insertAfter([{ _key: top._key }], paragraph(), "start")],
      };
    },
    actions: [
      (_, { events, key }: { events: Events; key?: string }) => [
        ...events.map((e) => raise(e)),
        ...(key ? [effect(() => focusCode(root(), key))] : []),
      ],
    ],
  }),
  defineBehavior({
    on: "delete.backward",
    guard: ({ snapshot }) => {
      const place = placeOf(snapshot);
      if (!place?.content || place.content.length > 1 || !isEmpty(place.block)) return false;
      if (place.block.listItem) return false;
      const path = [{ _key: place.top._key }];
      return { events: [insertAfter(path, paragraph(), "start"), remove(path)] };
    },
    actions: [(_, { events }: { events: Events }) => events.map((e) => raise(e))],
  }),
  defineBehavior({
    on: "insert.text",
    guard: ({ snapshot, event }) => {
      if (event.text !== " ") return false;
      const place = placeOf(snapshot);
      if (!place || (place.block.listItem && place.block.listItem !== "bullet")) return false;
      const { block, path, offset, child } = place;
      const [first] = block.children as { _key: string; text?: string }[];
      if (first?._key !== (child as { _key?: string })?._key) return false;
      const checked = /^\[([ xX]?)\]$/.exec((first?.text ?? "").slice(0, offset))?.[1];
      if (checked === undefined) return false;
      const point = (n: number) => ({
        path: [...path, "children", { _key: first?._key }],
        offset: n,
      });
      return {
        events: [
          { type: "delete.text", at: { anchor: point(0), focus: point(offset) } },
          {
            type: "block.set",
            at: at(path),
            props: {
              style: "normal",
              listItem: "task",
              level: Number(block.level ?? 1),
              checked: /x/i.test(checked),
            },
          },
        ] as unknown as Events,
      };
    },
    actions: [(_, { events }: { events: Events }) => events.map((e) => raise(e))],
  }),
];

/** Starts a picture (`![`) or a link (`[[`) as one types it, where the project's pictures or notes are
 * listed. Escape before one is chosen takes it out again: what was asked for is not wanted. */
export function startTyped(editor: Editor, text: "![" | "[["): void {
  const begun = text === "![" ? /!\[[^\]\n]*$/ : /\[\[[^\]\n]*$/;
  editor.send({ type: "insert.text", text });
  const pressed = (e: KeyboardEvent) => {
    const { selection, value } = editor.getSnapshot().context;
    const focus = selection?.focus;
    const span = (
      value.find((b) => b._key === (focus?.path[0] as { _key?: string })?._key) as
        | { children?: { _key: string; text?: string }[] }
        | undefined
    )?.children?.find((c) => c._key === (focus?.path[2] as { _key?: string })?._key);
    const from = span?.text?.slice(0, focus?.offset).search(begun) ?? -1;
    if (from >= 0 && e.key !== "Escape") return; // its name is being typed
    window.removeEventListener("keydown", pressed, true);
    if (from < 0 || !focus) return;
    editor.send({ type: "delete", at: { anchor: { ...focus, offset: from }, focus } });
  };
  window.addEventListener("keydown", pressed, true);
}
