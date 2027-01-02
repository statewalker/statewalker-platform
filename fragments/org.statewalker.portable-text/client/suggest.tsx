// What helps with links while a note is written: suggestions as one types (`[[` a note or a file,
// `#` in it a heading, `![` a picture, `/` a block), the field for a link's address (Ctrl+K), and
// the card beside a link the pointer rests on, which shows the note or offers to make it.

import {
  type Editor,
  type EditorSelection,
  type PortableTextBlock,
  useEditor,
} from "@portabletext/editor";
import { effect, raise } from "@portabletext/editor/behaviors";
import {
  getActiveAnnotations,
  getFocusSpan,
  getFocusTextBlock,
  isActiveDecorator,
} from "@portabletext/editor/selectors";
import {
  defineTypeaheadPicker,
  type TypeaheadPickerDefinition,
  type TypeaheadSelectEvent,
  useTypeaheadPicker,
} from "@portabletext/plugin-typeahead-picker";
import { Button, Icon, Input } from "@statewalker/core.ui.view-shadcn";
import { best } from "@statewalker/system.files/addresses";
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { BLOCKS, focusCode, inserting, type Path } from "./blocks.js";
import { t } from "./i18n.js";
import type { Links, Place, Target } from "./links.js";
import { DocumentUri, noteIn, StaticNote } from "./static.js";
import { LISTS, STYLES } from "./tools.js";

/** A panel beside a place of the page: under it, or above where there is no room, or with `above`
 * wherever there is room there. */
export function Beside({
  at,
  width,
  above,
  children,
  ...rest
}: {
  at: DOMRect;
  width: number;
  above?: boolean;
  children: ReactNode;
  onMouseEnter?(): void;
  onMouseLeave?(): void;
}) {
  const up = above
    ? at.top > 60
    : at.bottom + 300 > window.innerHeight && at.top > window.innerHeight / 2;
  const style: CSSProperties = {
    width: `min(${width}px, calc(100vw - 16px))`,
    left: Math.max(8, Math.min(at.left, window.innerWidth - width - 8)),
    ...(up ? { bottom: window.innerHeight - at.top + 6 } : { top: at.bottom + 6 }),
  };
  return createPortal(
    <div
      {...rest}
      style={style}
      className="fixed z-50 rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md"
    >
      {children}
    </div>,
    document.body,
  );
}

type Choice = Pick<Target, "key" | "label" | "detail" | "icon">;

function Choices({
  items,
  selected,
  label,
  onSelect,
  onPick,
}: {
  items: readonly Choice[];
  selected: number;
  label: string;
  onSelect(index: number): void;
  onPick(index: number): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    <div ref={list} role="listbox" aria-label={label} className="max-h-72 overflow-auto">
      {items.map((item, i) => (
        // the keys are the text's, which keeps the focus
        // biome-ignore lint/a11y/useKeyWithClickEvents: see above
        // biome-ignore lint/a11y/useFocusableInteractive: see above
        <div
          key={item.key}
          role="option"
          aria-selected={i === selected}
          className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1 aria-selected:bg-accent aria-selected:text-accent-foreground"
          onMouseMove={() => i !== selected && onSelect(i)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(i)}
        >
          <Icon name={item.icon ?? "file"} className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate" dir="auto">
            {item.label}
          </span>
          {item.detail ? (
            <span className="ms-auto max-w-[50%] shrink-0 truncate ps-3 text-xs text-muted-foreground">
              {item.detail}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Where the cursor is on the page. */
export function caretRect(): DOMRect | undefined {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return undefined;
  const rect = selection.getRangeAt(0).getBoundingClientRect?.();
  if (rect?.height) return rect;
  // an empty paragraph has no letter to measure
  const { focusNode } = selection;
  const element = focusNode instanceof Element ? focusNode : focusNode?.parentElement;
  return element?.getBoundingClientRect();
}

// ---- while typing ----

const linkOf = (text: string, href: string) => [
  raise({
    type: "insert.span",
    text,
    annotations: [{ name: "link", value: { href } }],
    decorators: [],
  }),
  raise({ type: "insert.span", text: " ", annotations: [], decorators: [] }),
];

interface Block extends Choice {
  style?: string;
  list?: string;
  make?(): PortableTextBlock;
  text?: string;
}
const blocks: readonly Block[] = [
  ...STYLES.filter((s) => /^h[1-3]$/.test(s.name)).map(({ id, title, name }) => ({
    key: id,
    label: title,
    icon: "file-type",
    style: name,
  })),
  ...LISTS.map(({ id, title, name, icon }) => ({ key: id, label: title, icon, list: name })),
  { key: "quote", label: "Quote", icon: "quote", style: "blockquote" },
  ...BLOCKS.map(({ id, title, icon, make }) => ({ key: id, label: title, icon, make })),
  { key: "link", label: "Link to a note", detail: "[[", icon: "link", text: "[[" },
  { key: "picture", label: "Picture or note", detail: "![", icon: "image", text: "![" },
];

/** What stands among words, for `/` after one. */
const inWords = blocks.filter((b) => b.text);

/** Each with its name in the interface language. */
const named = (all: readonly Block[]): Block[] =>
  all.map((b) => ({
    ...b,
    label: b.text ? t(`suggest.${b.key}`, {}, b.label) : t(`tools.${b.key}`, {}, b.label),
  }));

/** Whether words stand before the `/` at the cursor, and a space between. */
function afterWord(snapshot: Snapshot): boolean {
  const span = getFocusSpan(snapshot)?.node;
  const before = span?.text.slice(0, snapshot.context.selection?.focus.offset) ?? "";
  return /\S\s+(\/[^/\n]*)?$/.test(before);
}

/** The blocks `keyword` names: by their names first, then by other words for them ("info"). */
function found(keyword: string): readonly Block[] {
  const all = named(blocks);
  const first = best(keyword, all);
  const said = keyword.trim().toLowerCase();
  const others = BLOCKS.filter((b) => b.words?.split(" ").some((word) => word.startsWith(said)));
  // the English names find them too, in any language
  const keys = new Set([...others.map((b) => b.id), ...best(keyword, blocks).map((b) => b.key)]);
  return [...first, ...all.filter((b) => keys.has(b.key) && !first.includes(b))];
}

/** Whether what is typed for a picture is all that its paragraph holds. */
function alone({ event, snapshot }: Selected<Target> & { snapshot: Snapshot }) {
  const block = getFocusTextBlock(snapshot)?.node;
  const text = block?.children.map((c) => ("text" in c ? String(c.text) : "\0")).join("") ?? "\0";
  return !block?.listItem && text.trim() === `![${event.keyword.replace(/^\[/, "")}`;
}

type Snapshot = ReturnType<Editor["getSnapshot"]>;
type Selected<T> = { event: TypeaheadSelectEvent<T> };
const typed = <T,>({ event }: Selected<T>) => raise({ type: "delete", at: event.patternSelection });

/** The suggestions of a note being written. */
export function Suggestions({
  links,
  root,
}: {
  links: Links;
  root: RefObject<HTMLElement | null>;
}) {
  const pickers = useMemo(() => {
    const outsideCode = ({ snapshot }: { snapshot: Parameters<typeof plain>[0] }) =>
      plain(snapshot);
    return {
      // `[` starts it and the second `[` makes it one: a trigger is a single letter
      link: defineTypeaheadPicker<Target>({
        mode: "async",
        trigger: /\[/,
        keyword: /(?:\[[^\]\n]*)?/,
        guard: outsideCode,
        getMatches: async ({ keyword }) =>
          keyword.startsWith("[") ? links.targets(keyword.slice(1)) : [],
        onSelect: [(on) => [typed(on), ...linkOf(on.event.match.label, on.event.match.href)]],
      }),
      picture: defineTypeaheadPicker<Target>({
        mode: "async",
        trigger: /!/,
        keyword: /(?:\[[^\]\n]*)?/,
        guard: outsideCode,
        getMatches: async ({ keyword }) =>
          keyword.startsWith("[") ? links.shown(keyword.slice(1)) : [],
        onSelect: [
          (on) => {
            const { href, label } = on.event.match;
            const image = { src: href, alt: label.replace(/\.\w+$/, "") };
            // a note stands on lines of its own, and so does a picture with no words beside it: it is
            // as wide as the page
            if (noteIn(href) || alone(on))
              return [
                typed(on),
                raise({
                  type: "insert.block",
                  block: { _type: "image", ...image } as never,
                  placement: "auto",
                }),
              ];
            return [
              typed(on),
              raise({
                type: "insert.inline object",
                inlineObject: { name: "image", value: image },
              }),
            ];
          },
        ],
      }),
      block: defineTypeaheadPicker<Block>({
        trigger: /^\//,
        keyword: /[^/\n]*/,
        // a table's cell holds a line of text, no block
        guard: ({ snapshot }) =>
          plain(snapshot) && snapshot.context.selection?.focus.path.length === 3,
        getMatches: ({ keyword }) => (keyword ? found(keyword) : named(blocks)),
        onSelect: [
          (on) => {
            const { style, list, make, text } = on.event.match;
            if (style) return [typed(on), raise({ type: "style.add", style })];
            if (list) return [typed(on), raise({ type: "list item.add", listItem: list })];
            if (text) return [typed(on), raise({ type: "insert.text", text })];
            const block = make?.();
            if (!block) return [typed(on)];
            const { value, selection } = on.snapshot.context;
            return [
              typed(on),
              ...inserting(value, selection?.focus.path as Path, block).map((e) => raise(e)),
              ...(block._type === "code"
                ? [effect(() => focusCode(root.current ?? undefined, block._key))]
                : []),
            ];
          },
        ],
      }),
      // after a word, where no block begins: what is a part of the text
      words: defineTypeaheadPicker<Block>({
        trigger: /\//,
        keyword: /[^/\s]*/,
        guard: ({ snapshot }) => plain(snapshot) && afterWord(snapshot),
        getMatches: ({ keyword }) => (keyword ? best(keyword, named(inWords)) : named(inWords)),
        onSelect: [
          (on) => [typed(on), raise({ type: "insert.text", text: on.event.match.text ?? "" })],
        ],
      }),
    };
  }, [links, root]);
  return (
    <>
      <Suggest picker={pickers.link} label={t("suggest.links", {}, "Notes and files")} />
      <Suggest picker={pickers.picture} label={t("suggest.pictures", {}, "Pictures and notes")} />
      <Suggest picker={pickers.block} label={t("suggest.blocks", {}, "Blocks")} />
      <Suggest picker={pickers.words} label={t("suggest.words", {}, "Links and pictures")} />
    </>
  );
}

/** Whether what is typed at the cursor is text, not code. */
const plain = (snapshot: ReturnType<Editor["getSnapshot"]>) => !isActiveDecorator("code")(snapshot);

function Suggest<T extends Choice>({
  picker,
  label,
}: {
  picker: TypeaheadPickerDefinition<T>;
  label: string;
}) {
  const { snapshot, send } = useTypeaheadPicker(picker);
  const { matches, selectedIndex } = snapshot.context;
  const open = !snapshot.matches("idle") && matches.length > 0;
  const [at, setAt] = useState<DOMRect>();
  // it stays where it opened while one types on
  useLayoutEffect(() => setAt(open ? caretRect() : undefined), [open]);
  if (!open || !at) return null;
  return (
    <Beside at={at} width={360}>
      <Choices
        items={matches}
        selected={selectedIndex}
        label={label}
        onSelect={(index) => send({ type: "navigate to", index })}
        onPick={(index) => {
          send({ type: "navigate to", index });
          send({ type: "select" });
        }}
      />
    </Beside>
  );
}

// ---- a link's address ----

/** A link being edited, or made of the selection. */
export interface Edited {
  at: NonNullable<EditorSelection>;
  rect: DOMRect;
  link?: { _key: string; href: string };
}

/** What Ctrl+K edits: the link at the cursor, else the selection. */
export function editedLink(editor: Editor): Edited | undefined {
  const snapshot = editor.getSnapshot();
  const at = snapshot.context.selection;
  const rect = caretRect();
  if (!at || !rect) return undefined;
  const link = getActiveAnnotations(snapshot).find((a) => a._type === "link");
  const href = typeof link?.href === "string" ? link.href : "";
  return { at, rect, ...(link ? { link: { _key: link._key, href } } : {}) };
}

/** Whether a text is an address as it stands, not words to look for. */
const isAddress = (text: string) =>
  /^(?:[a-z][a-z0-9+.-]*:|\/|\.{1,2}\/|www\.|#)/i.test(text) || /%[\da-f]{2}/i.test(text);

/** An address as typed, without what would end it in Markdown. */
const typedAddress = (text: string) =>
  (/^www\./i.test(text) ? `https://${text}` : text).replace(
    /[\s<>()\\]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
  );

export function LinkField({
  edited,
  links,
  close,
}: {
  edited: Edited;
  links: Links;
  close(): void;
}) {
  const editor = useEditor();
  const was = edited.link?.href ?? "";
  const [text, setText] = useState(was);
  const [items, setItems] = useState<readonly Target[]>([]);
  const [selected, setSelected] = useState(0);
  /** What is looked up for the text in the field, until another is typed or the field closes. */
  const lookup = useRef<Promise<readonly Target[]> | undefined>(undefined);
  useEffect(() => {
    setItems([]);
    setSelected(0);
    const asked: Promise<readonly Target[]> =
      text === was || !text.trim() || isAddress(text.trim())
        ? Promise.resolve([])
        : links.targets(text).catch(() => []);
    lookup.current = asked;
    void asked.then((found) => lookup.current === asked && setItems(found));
    return () => {
      lookup.current = undefined;
    };
  }, [text, was, links]);
  const { at, link } = edited;
  const done = () => {
    close();
    editor.send({ type: "focus" });
  };
  const put = (href: string, label: string) => {
    if (link && !href) editor.send({ type: "annotation.remove", annotation: { name: "link" }, at });
    else if (link)
      editor.send({
        type: "annotation.set",
        at: [...at.focus.path.slice(0, -2), "markDefs", { _key: link._key }] as never,
        props: { href },
      });
    else if (href && isCollapsed(at) && !inWord(editor, at)) {
      editor.send({ type: "select", at });
      editor.send({
        type: "insert.span",
        text: label,
        annotations: [{ name: "link", value: { href } }],
        decorators: [],
      });
    } else if (href)
      editor.send({ type: "annotation.add", annotation: { name: "link", value: { href } }, at });
    done();
  };
  const pick = async (index: number) => {
    // Enter may come before the answer: the name typed is still what is meant
    const asked = lookup.current;
    const item = items[index] ?? (await asked)?.[index];
    if (lookup.current !== asked) return;
    if (item) return put(item.href, item.label);
    if (text === was) return done();
    put(typedAddress(text.trim()), text.trim());
  };
  return (
    <Beside at={edited.rect} width={380}>
      <div className="flex items-center gap-1">
        <Input
          autoFocus
          value={text}
          aria-label={t("link.address", {}, "Link")}
          placeholder={t("link.placeholder", {}, "A note, a file or a web address")}
          className="h-8 border-0 shadow-none focus-visible:ring-0"
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={close}
          onKeyDown={(e) => {
            const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (step && items.length) setSelected((selected + step + items.length) % items.length);
            else if (e.key === "Enter" && !e.nativeEvent.isComposing) void pick(selected);
            else if (e.key === "Escape") done();
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
        {link ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-muted-foreground"
            aria-label={t("link.remove", {}, "Remove link")}
            title={t("link.remove", {}, "Remove link")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => put("", "")}
          >
            <Icon name="trash-2" className="size-4" />
          </Button>
        ) : null}
      </div>
      {items.length ? (
        <Choices
          items={items}
          selected={selected}
          label={t("suggest.links", {}, "Notes and files")}
          onSelect={setSelected}
          onPick={(index) => void pick(index)}
        />
      ) : null}
    </Beside>
  );
}

/** Whether the cursor stands inside a word: the link is then the word's, as Bold is. */
function inWord(editor: Editor, { focus }: NonNullable<EditorSelection>): boolean {
  const last = focus.path.at(-1);
  const key = typeof last === "object" && "_key" in last ? last._key : undefined;
  const { value } = editor.getSnapshot().context;
  const text = key ? textOf(value, key) : undefined;
  return /[\p{L}\p{N}]{2}/u.test(
    text?.slice(Math.max(0, focus.offset - 1), focus.offset + 1) ?? "",
  );
}
/** The text of the span `key`, wherever it stands: a table's cell holds its own. */
function textOf(node: unknown, key: string): string | undefined {
  if (!node || typeof node !== "object") return undefined;
  if ("_key" in node && node._key === key && "text" in node) return String(node.text);
  for (const child of Object.values(node)) {
    const found = textOf(child, key);
    if (found !== undefined) return found;
  }
  return undefined;
}

const isCollapsed = ({ anchor, focus }: NonNullable<EditorSelection>) =>
  anchor.offset === focus.offset && JSON.stringify(anchor.path) === JSON.stringify(focus.path);

// ---- where a link leads ----

/** What the card shows: the note there, or that there is none. */
export interface Shown {
  rect: DOMRect;
  place: Place;
  blocks?: Awaited<ReturnType<Links["preview"]>>;
}

export function LinkCard({
  shown,
  links,
  stay,
  close,
}: {
  shown: Shown;
  links: Links;
  /** The pointer is over the card. */
  stay(on: boolean): void;
  close(): void;
}) {
  const [error, setError] = useState("");
  const { place, blocks } = shown;
  const name = place.path.slice(place.path.lastIndexOf("/") + 1);
  return (
    <Beside
      at={shown.rect}
      width={420}
      onMouseEnter={() => stay(true)}
      onMouseLeave={() => stay(false)}
    >
      <div data-testid="pt-link-card" className="max-h-72 overflow-auto px-3 py-2">
        {blocks ? (
          <DocumentUri.Provider value={place.uri}>
            <StaticNote blocks={blocks} />
          </DocumentUri.Provider>
        ) : (
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate" dir="auto">
              {error || t("link.missing", { name }, "{name} isn't there yet")}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                links
                  .create(place)
                  .then(close, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
              }
            >
              {t("link.create", {}, "Create note")}
            </Button>
          </div>
        )}
      </div>
    </Beside>
  );
}
