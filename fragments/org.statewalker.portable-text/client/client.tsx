// The Portable Text fragment's client half: `RichTextEditor`, a rich-text editor of a Markdown
// file on @portabletext/editor. It is rendered with the page's React: the page and the client
// halves are one build, React one chunk of it. Its tools are in the page's toolbox and menus
// (./tools.tsx); the note's properties are lines above the text (./properties-view.tsx).
//
// The Markdown is the view object's draft field, shared by every connection: the editor's blocks
// are written back as Markdown after a pause in typing, the parts nobody edited letter for letter
// (./document.ts), and what another connection wrote is taken into them (./take.ts). Mod-S runs
// the object's `save`. The reading view (Ctrl+E) shows the same blocks, which nobody types in.

import { type Editor, EditorProvider, PortableTextEditable, useEditor } from "@portabletext/editor";
import {
  BehaviorPlugin,
  EditorRefPlugin,
  EventListenerPlugin,
  NodePlugin,
} from "@portabletext/editor/plugins";
import { getSelectedTextBlocks } from "@portabletext/editor/selectors";
import { MarkdownShortcutsPlugin } from "@portabletext/plugin-markdown-shortcuts";
import {
  type ClientRenderer,
  draftText,
  type EditorTool,
  FoundMarks,
  type FoundText,
  headingEntries,
  type InstanceContext,
  mergeTexts,
  rangeBetween,
} from "@statewalker/core.sdk/client";
import { headingAt, isNote, sectionIn, slugsOf } from "@statewalker/system.files/addresses";
import { MARKDOWN_EDITOR_SETTING, OpenResource } from "@statewalker/system.files/api";
import { provideCells } from "@statewalker/system.files/cells";
import { labelOf } from "@statewalker/system.files/code-editor";
import { SetSetting } from "@statewalker/system.workbench/api";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ID, PAGE_SLOT, RICH_TEXT_EDITOR, type RichTextEditorProps } from "../src/api.js";
import { BlockMenu, BlockMenus, dragging, type MenuAt, menuOf } from "./block-tools.js";
import { focusCode, pathAtCursor, startUnder, typing, writeAtEnd } from "./blocks.js";
import { CellsOfNote, type CellsState, type Tell } from "./cells/page.js";
import { drawCells } from "./cells/preview.js";
import {
  blockAtLine,
  frontMatter,
  headingsOf,
  isProperties,
  type MarkdownDocument,
  propertiesBlock,
  readDocument,
  writeDocument,
} from "./document.js";
import { setTexts } from "./i18n.js";
import { Links, partIn } from "./links.js";
import { blocksToMarkdown } from "./markdown.js";
import { nodes } from "./nodes.js";
import { Page } from "./page-context.js";
import { pageProperties } from "./page-properties.js";
import { Properties } from "./properties-view.js";
import { schemaDefinition } from "./schema.js";
import { type KeptSelection, keptSelection, moved, selectionOf } from "./selection.js";
import { Content, DocumentUri, Embeds, MAX_EMBEDS } from "./static.js";
import {
  type Shown as Card,
  type Edited,
  editedLink,
  LinkCard,
  LinkField,
  Suggestions,
} from "./suggest.js";
import { table } from "./table.js";
import { cursorKept, takeIn } from "./take.js";
import { type Keys, PageTools } from "./tools.js";

/** Tells the page the outline of what `editor` holds (its headings, and the one the cursor is
 * under), and how to go to one of its sections. */
export function publishOutline(
  editor: Pick<Editor, "getSnapshot" | "send" | "dom">,
  context: InstanceContext,
  /** Goes to a line of the note's Markdown. */
  toLine?: (line: number, found?: FoundText) => void,
  /** Marks what was found from the block `first` up to the block `end` (the note's, without). */
  mark?: (found: FoundText | undefined, first?: string, end?: string) => void,
) {
  const { value, selection } = editor.getSnapshot().context;
  const headings = headingsOf(value);
  const { entries, ids } = headingEntries(headings);
  const first = selection?.focus.path[0];
  const key = first && typeof first === "object" && "_key" in first ? first._key : undefined;
  const cursor = value.findIndex((b) => b._key === key);
  const order = new Map(value.map((b, i) => [b._key, i]));
  const at = headings.findLastIndex((h) => (order.get(h.key) ?? 0) <= cursor);
  context.outline?.({
    entries,
    ...(at >= 0 ? { active: ids[at] } : {}),
    go(id) {
      goTo(editor, headings[ids.indexOf(id)]?.key);
    },
  });
  context.places?.(({ section, startLine, found }) => {
    if (section === undefined) {
      if (startLine) toLine?.(startLine, found);
      return;
    }
    const now = editor.getSnapshot().context.value;
    const keys = new Set(headingsOf(now).map((h) => h.key));
    const headings = now.filter((b) => keys.has(b._key));
    // a section's key is of its heading's source
    const sources = headings.map((b) => blocksToMarkdown([b]).replace(/^#+\s*/, ""));
    const at = section ? headingAt(section, sources) : -1;
    // a section that is no more: where its lines were, with nothing marked
    if (section && at < 0) {
      mark?.(undefined);
      if (startLine) toLine?.(startLine);
      return;
    }
    goTo(editor, section ? headings[at]?._key : now[0]?._key);
    mark?.(found, headings[at]?._key, headings[at + 1]?._key);
  });
}

/** What the Markdown typed at the start of a line, or around words, makes of them. */
const shortcuts: Parameters<typeof MarkdownShortcutsPlugin>[0] = {
  boldDecorator: ({ context }) => named(context.schema.decorators, "strong"),
  italicDecorator: ({ context }) => named(context.schema.decorators, "em"),
  codeDecorator: ({ context }) => named(context.schema.decorators, "code"),
  strikeThroughDecorator: ({ context }) => named(context.schema.decorators, "strike-through"),
  defaultStyle: ({ context }) => named(context.schema.styles, "normal"),
  headingStyle: ({ context, props }) => named(context.schema.styles, `h${props.level}`),
  blockquoteStyle: ({ context }) => named(context.schema.styles, "blockquote"),
  orderedList: ({ context }) => named(context.schema.lists, "number"),
  unorderedList: ({ context }) => named(context.schema.lists, "bullet"),
  horizontalRuleObject: ({ context }) => {
    const _type = named(context.schema.blockObjects, "horizontal-rule");
    return _type ? { _type } : undefined;
  },
  linkObject: ({ context, props }) => {
    const _type = named(context.schema.annotations, "link");
    return _type ? { _type, href: props.href } : undefined;
  },
};
/** `name`, where what may be written has it: a table's cell has no headings. */
const named = (of: readonly { name: string }[], name: string) =>
  of.find((x) => x.name === name)?.name;

/** Puts the cursor on the block `key`, and shows it. */
function goTo(editor: Pick<Editor, "getSnapshot" | "send" | "dom">, key: string | undefined) {
  const block = editor.getSnapshot().context.value.find((b) => b._key === key);
  if (!block) return;
  const child = (block.children as { _key: string }[] | undefined)?.[0]?._key;
  const point = {
    path: [{ _key: block._key }, ...(child ? ["children", { _key: child }] : [])],
    offset: 0,
  };
  editor.send({ type: "focus" });
  editor.send({ type: "select", at: { anchor: point, focus: point } });
  // once the selection is drawn
  requestAnimationFrame(() =>
    editor.dom.getStartBlockElement(editor.getSnapshot())?.scrollIntoView({ block: "start" }),
  );
}

interface Shown {
  document: MarkdownDocument;
  /** Bumped when the blocks come from elsewhere: the editor starts again with them. */
  revision: number;
  uri: string;
  placeholder: string;
  /** Whether links are written from the top of the project. */
  fromTop: boolean;
  /** Whether the note's cells wait for the reader to let them run. */
  ask: boolean;
  /** Whether a build makes a page of the note: it is beside the text, unless `alone`. */
  paged: boolean;
  alone: boolean;
  /** Whether the note is only read. It outlives another writer's text. */
  reading: boolean;
}

/** What is asked of an open editor. */
interface Open {
  /** Writes at once the edit still waiting for its pause: called as the editor closes. */
  flush?(): void;
  /** Takes in what others wrote, given with the text the editor was last written as; returns the
   * document it then holds, or nothing where the editor has to start again. */
  take?(next: MarkdownDocument, written: MarkdownDocument): MarkdownDocument | undefined;
}

function RichText({
  shown,
  setReading,
  context,
  leaving,
  cursor,
  onChange,
  onSave,
  openSource,
  first: opensFirst,
  setAlone,
}: {
  shown: Shown;
  setReading(on: boolean): void;
  /** Given what others ask of the open editor. */
  leaving: Open;
  /** Where the cursor is, in this text; the editor starts there. */
  cursor: { at?: KeptSelection | undefined };
  context: InstanceContext;
  onChange(markdown: string): void;
  onSave(): void;
  openSource?: () => void;
  /** Whether Markdown files open in this editor, and what makes them. */
  first?: { on: boolean; set(): void };
  setAlone(on: boolean): void;
}) {
  const editor = useRef<Editor | null>(null);
  // the properties are not the editor's: they are written with its blocks
  const [first] = useState(() => shown.document.blocks.find(isProperties));
  const [properties, setProperties] = useState(() => frontMatter(first));
  const front = useRef(first);
  /** What the blocks are written over: another writer's text takes its place. */
  const held = useRef(shown.document);
  const ready = useRef(false);
  const [adding, setAdding] = useState(false);
  const [cells, setCells] = useState<CellsState>();
  const [codes, setCodes] = useState(false);
  const keys = useRef<Keys>({}).current;
  const { reading, paged } = shown;
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // after a burst of operations, the editor's value as Markdown (a toolbar change makes no
  // mutation event until the next typing, so operations are watched too)
  const write = () => {
    clearTimeout(pending.current);
    pending.current = undefined;
    const value = editor.current?.getSnapshot().context.value;
    const top = front.current;
    if (value) onChange(writeDocument(held.current, top ? [top, ...value] : value));
  };
  const changed = () => {
    clearTimeout(pending.current);
    pending.current = setTimeout(write, 150);
  };
  leaving.flush = () => pending.current !== undefined && write();
  /** The blocks that came with the text; the others were begun here. */
  const came = useRef(new Set(shown.document.blocks.map((block) => block._key)));
  leaving.take = (next, written) => {
    const at = editor.current;
    if (!at || !ready.current || gone.current) return undefined;
    const { value: live } = at.getSnapshot().context;
    const own = written.blocks.filter((block) => !isProperties(block));
    const taken = takeIn(next, live, own, front.current, (key) => !came.current.has(key));
    for (const block of next.blocks) came.current.add(block._key);
    held.current = taken.document;
    front.current = taken.document.blocks.find(isProperties);
    setProperties(frontMatter(front.current));
    const was = cursor.at;
    if (taken.patches.length)
      at.send({ type: "patches", patches: taken.patches as never, snapshot: taken.value });
    const { value, selection } = at.getSnapshot().context;
    // the cursor was in a block that others wrote anew
    const back = was && keptSelection(selection, value) ? undefined : was;
    const place = back && selectionOf(moved(back, live, taken.value), value);
    if (place) at.send({ type: "select", at: place });
    outline();
    return taken.document;
  };
  const marks = useRef<FoundMarks>(undefined);
  const mark = (found: FoundText | undefined, first?: string, end?: string) => {
    const text = root.current?.querySelector<HTMLElement>("[data-testid=pt-editable]");
    if (!text) return;
    if (marks.current?.root !== text) {
      marks.current?.clear();
      marks.current = new FoundMarks(text);
    }
    const drawn = (key?: string) =>
      key === undefined
        ? undefined
        : (text.querySelector(`[data-pt-path="${CSS.escape(`[_key=="${key}"]`)}"]`) ?? undefined);
    marks.current.show(found, () => rangeBetween(text, drawn(first), drawn(end)));
  };
  const toLine = (line: number, sought?: FoundText) => {
    const at = editor.current;
    if (!at) return;
    const top = front.current;
    const { value } = at.getSnapshot().context;
    const found = blockAtLine(held.current, top ? [top, ...value] : value, line);
    if (!found) return;
    goTo(at, found.block._key);
    const next = value[value.findIndex((b) => b._key === found.block._key) + 1];
    mark(sought, found.block._key, next?._key);
    // a code block's own field, whose code opens as the block is selected
    if (found.block._type === "code")
      focusCode(root.current ?? undefined, found.block._key, found.line);
  };
  /** Tells the note's cells what it holds. */
  const tell = useRef<Tell>(undefined);
  // the outline and the cells too, after a pause: of a change from anywhere, and of the cursor's
  // moves
  const outlined = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const outline = () => {
    clearTimeout(outlined.current);
    outlined.current = setTimeout(() => {
      if (!editor.current) return;
      publishOutline(editor.current, context, toLine, mark);
      tell.current?.(editor.current.getSnapshot().context.value, frontMatter(front.current));
    }, 150);
  };
  // An editor belongs to the document it was started with (RichText's key): once another writer's
  // text has replaced it, what it still reports is dropped, never saved over that text.
  const gone = useRef(false);
  /** The pointer is down: it says where the cursor goes. */
  const pressed = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      marks.current?.clear();
      clearTimeout(outlined.current);
      clearTimeout(pending.current);
    };
  }, []);
  const save = () => {
    write();
    onSave();
  };
  const { uri, fromTop } = shown;
  const links = useMemo(
    () => new Links(context, uri, fromTop, () => editor.current?.getSnapshot().context.value ?? []),
    [context, uri, fromTop],
  );
  const embeds = useMemo(
    () => ({
      links,
      watch: context.watch,
      embed: context.embed,
      inside: [uri],
      room: { left: MAX_EMBEDS },
    }),
    [links, context, uri],
  );
  const [edited, setEdited] = useState<Edited>();
  const card = useLinkCard(links, editor);
  const root = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuAt>();
  const [tools, setTools] = useState<readonly EditorTool[]>([]);
  const [behaviors] = useState(() => [
    ...dragging,
    ...cursorKept,
    ...typing(() => root.current ?? undefined),
  ]);
  const setFront = (markdown: string) => {
    front.current = markdown ? propertiesBlock(markdown, front.current) : undefined;
    setProperties(markdown);
    changed();
    outline();
  };
  const changeFront = useRef(setFront);
  changeFront.current = setFront;
  useEffect(() => {
    context.properties?.(pageProperties(properties, reading, (m) => changeFront.current(m)));
  }, [context, properties, reading]);
  const [closeMenu] = useState(() => () => setMenu(undefined));
  /** The tools of the block with the cursor; false when it is in none. */
  const openBlock = () => {
    const path = editor.current && pathAtCursor(editor.current);
    const { anchorNode: at } = document.getSelection() ?? {};
    const element = at instanceof Element ? at : at?.parentElement;
    if (!editor.current || !path || !element || !root.current?.contains(element)) return false;
    setMenu(menuOf(editor.current, path, element));
    return true;
  };
  const page = useMemo(
    () => ({
      follow: card.follow,
      rest: card.rest,
      reading,
      fixed: context.reading === true,
      run: (command: string, args?: unknown) => context.run(command, args),
      front: () => frontMatter(front.current),
      paged,
    }),
    [card.follow, card.rest, reading, context, paged],
  );
  return (
    <div
      ref={root}
      className="flex min-h-64 min-w-0 flex-1 flex-col overflow-hidden bg-background"
      data-testid="portable-text-editor"
      data-reading={reading || undefined}
      onPointerDownCapture={() => {
        pressed.current = true;
        addEventListener("pointerup", () => (pressed.current = false), { once: true });
      }}
      onKeyDownCapture={(e) => {
        // the tools of the block with the cursor, as in the page's other editors
        if (e.altKey && e.key === "F10" && !reading) {
          if (!openBlock()) return;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // with a block chosen that is no text (a picture, a chart), the library takes Tab for the
        // level of a list and does nothing: it goes on to what is in the block, and out of it
        if (e.key === "Tab" && editor.current && typedIn(e.target) === "text") {
          if (!getSelectedTextBlocks(editor.current.getSnapshot()).length) e.stopPropagation();
          return;
        }
        // the page runs the keys pressed elsewhere in the view
        const where = typedIn(e.target);
        if (!where || !keys.press?.(e.nativeEvent, where)) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Content.Provider value={context.content}>
        <DocumentUri.Provider value={shown.uri}>
          <Embeds.Provider value={embeds}>
            <Page.Provider value={page}>
              <EditorProvider
                initialConfig={{
                  schemaDefinition,
                  initialValue: shown.document.blocks.filter((block) => !isProperties(block)),
                  readOnly: reading,
                }}
              >
                <EditorRefPlugin ref={editor} />
                <EventListenerPlugin
                  on={(event) => {
                    if (gone.current) return;
                    if (event.type === "ready" && editor.current) {
                      ready.current = true;
                      const { value } = editor.current.getSnapshot().context;
                      const at = selectionOf(cursor.at, value);
                      // not the focus: a view that is drawn does not take it
                      if (at) editor.current.send({ type: "select", at });
                    } else if (event.type === "focused" && !pressed.current && editor.current) {
                      // by the keyboard or the page: the browser puts the cursor at the start
                      const { value } = editor.current.getSnapshot().context;
                      const at = selectionOf(cursor.at, value);
                      if (at) editor.current.send({ type: "select", at });
                    } else if (event.type === "selection" && editor.current) {
                      // the first place the cursor has, not by a click: where the page begins
                      if (!cursor.at && !pressed.current && !reading && startUnder(editor.current))
                        return;
                      const { value, selection } = editor.current.getSnapshot().context;
                      if (selection) cursor.at = keptSelection(selection, value);
                      context.state?.changed();
                    }
                    if (/^(ready|operation|mutation|selection|value changed)$/.test(event.type))
                      outline();
                    if (event.type === "mutation") changed();
                    else if (event.type === "operation" && event.origin === "local") changed();
                  }}
                />
                <NodePlugin nodes={nodes} />
                <table.Plugin />
                <Mode reading={reading} />
                <BehaviorPlugin behaviors={behaviors} />
                <MarkdownShortcutsPlugin {...shortcuts} />
                {reading ? null : <Suggestions links={links} root={root} />}
                {menu && !reading ? (
                  <BlockMenu menu={menu} tools={tools} root={root} close={closeMenu} />
                ) : null}
                {edited ? (
                  <LinkField edited={edited} links={links} close={() => setEdited(undefined)} />
                ) : null}
                {card.element}
                <PageTools
                  context={context}
                  reading={reading}
                  setReading={setReading}
                  addProperty={() => setAdding(true)}
                  openBlock={openBlock}
                  editLink={() => editor.current && setEdited(editedLink(editor.current))}
                  openLink={() => {
                    const href = editor.current && editedLink(editor.current)?.link?.href;
                    const { anchorNode: at } = document.getSelection() ?? {};
                    const beside = at instanceof Element ? at : at?.parentElement;
                    const link = beside?.closest<HTMLElement>("a") ?? beside ?? root.current;
                    if (href && link) void card.follow(href, link as HTMLElement);
                  }}
                  onSave={save}
                  openSource={openSource}
                  first={opensFirst}
                  page={
                    paged ? { on: !shown.alone, set: (on: boolean) => setAlone(!on) } : undefined
                  }
                  cells={cells}
                  codes={codes}
                  setCodes={setCodes}
                  keys={keys}
                  root={root}
                  onTools={setTools}
                />
                <BlockMenus.Provider value={setMenu}>
                  <div className="min-h-0 flex-1 overflow-auto">
                    <CellsOfNote ask={shown.ask} tell={tell} codes={codes} onState={setCells}>
                      <div className="mx-auto flex min-h-full max-w-3xl flex-col px-8 py-6">
                        <Properties
                          markdown={properties}
                          reading={reading}
                          adding={adding}
                          setAdding={setAdding}
                          onChange={setFront}
                        />
                        <PortableTextEditable
                          className="sw-pt flex-1 outline-none"
                          data-testid="pt-editable"
                          aria-label={labelOf(uri)}
                          onDragOver={(e) => {
                            // the page's docking takes each drag over it for its own first, and
                            // the editor would leave it alone
                            e.isDefaultPrevented = () => false;
                          }}
                          onClick={(e) => {
                            // under the last block, where that is no line to write on
                            if (reading || e.target !== e.currentTarget || !editor.current) return;
                            const last = e.currentTarget.lastElementChild?.getBoundingClientRect();
                            if (last && e.clientY > last.bottom) writeAtEnd(editor.current);
                          }}
                          spellCheck={!reading}
                          renderPlaceholder={() => (
                            <span className="text-muted-foreground">{shown.placeholder}</span>
                          )}
                        />
                      </div>
                    </CellsOfNote>
                  </div>
                </BlockMenus.Provider>
              </EditorProvider>
            </Page.Provider>
          </Embeds.Provider>
        </DocumentUri.Provider>
      </Content.Provider>
    </div>
  );
}

/** How long the pointer rests on a link before its card opens, and leaves before it closes. */
const REST = 450;
const LEAVE = 250;

/** Follows the note's links, and shows where the one under the pointer leads. */
function useLinkCard(links: Links, editor: RefObject<Editor | null>) {
  const [shown, setShown] = useState<Card>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The last link asked about: an answer for one left meanwhile is dropped. */
  const asked = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const soon = (ms: number, run: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(run, ms);
  };
  const close = () => {
    asked.current++;
    setShown(undefined);
  };
  /** Where `href` leads, and whether a file is there; a member not allowed to know hears no. */
  const look = async (href: string) => {
    const place = await links.placeOf(href);
    return place && { place, exists: await links.exists(place.uri).catch(() => false) };
  };
  const [on] = useState(() => ({
    rest(href: string, link: HTMLElement | undefined) {
      if (!link) return soon(LEAVE, close);
      if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("resource:")) return;
      soon(REST, async () => {
        const turn = ++asked.current;
        const found = await look(href).catch(() => undefined);
        if (!found || !isNote(found.place.path)) return;
        const { uri, part } = found.place;
        const blocks = found.exists ? await links.preview(uri, part) : undefined;
        if (asked.current === turn && link.isConnected)
          setShown({ rect: link.getBoundingClientRect(), place: found.place, blocks });
      });
    },
    async follow(href: string, link: HTMLElement, newTab = false) {
      if (/^(https?:|mailto:)/i.test(href)) {
        window.open(href, "_blank", "noopener,noreferrer");
        return;
      }
      if (href.startsWith("#")) {
        const at = editor.current;
        const headings = headingsOf(at?.getSnapshot().context.value ?? []);
        const index = slugsOf(headings.map((h) => h.label)).indexOf(partIn(href));
        if (at) goTo(at, headings[index]?.key);
        return;
      }
      clearTimeout(timer.current);
      const turn = ++asked.current;
      const found = await look(href);
      if (asked.current !== turn || !found) return;
      if (found.exists || !isNote(found.place.path)) {
        close();
        await links.open(found.place.uri, newTab, sectionIn(href));
      } else setShown({ rect: link.getBoundingClientRect(), place: found.place });
    },
  }));
  const element = shown ? (
    <LinkCard
      shown={shown}
      links={links}
      stay={(over) => (over ? clearTimeout(timer.current) : soon(LEAVE, close))}
      close={close}
    />
  ) : null;
  return { ...on, element };
}

/** Whether a key goes to a field (a property, a code block) or to the note's text. */
function typedIn(target: EventTarget): "field" | "text" | undefined {
  if (!(target instanceof HTMLElement)) return undefined;
  // a code block's field is a CodeMirror, whose content is editable as the note's is
  if (target.closest("input, textarea, .cm-editor")) return "field";
  return target.closest("[contenteditable=true]") ? "text" : undefined;
}

/** Turns the editor's typing off and on with the reading view. */
function Mode({ reading }: { reading: boolean }) {
  const editor = useEditor();
  useEffect(() => {
    editor.send({ type: "update readOnly", readOnly: reading });
  }, [editor, reading]);
  return null;
}

/** Why a page is not shown to a reader: the note stands alone then. */
const NOT_SHOWN = new Set(["empty", "unknown", "refused", "failed"]);

/** How long after a key others' changes wait to be shown. */
const TYPING = 1500;

export function activate(renderer: ClientRenderer): void {
  provideCells(drawCells);
  renderer.define(
    RICH_TEXT_EDITOR,
    (props: RichTextEditorProps, context) => {
      setTexts(props.texts);
      const element = document.createElement("div");
      const text = document.createElement("div");
      const root = createRoot(text);
      element.className = "sw-fill sw-pt-panes";
      text.className = "sw-pt-note";
      element.append(text);
      // a note that a build makes a page of is seen as that page too, its cells run there
      const paged = props.page === "yes" && !!context.embed;
      const page = document.createElement("div");
      page.className = "sw-pt-page";
      const stopPage = paged ? context.embed?.(page, PAGE_SLOT) : undefined;
      if (paged) element.append(page);
      /** Whether the page is there, for who may see it. */
      const besides = () => {
        const why = page.querySelector<HTMLElement>("[data-closed]")?.dataset.closed;
        element.dataset.page = paged && !shown.alone && !(why && NOT_SHOWN.has(why)) ? "yes" : "";
      };
      const closed = new MutationObserver(() => besides());
      if (paged)
        closed.observe(page, {
          attributes: true,
          attributeFilter: ["data-closed"],
          subtree: true,
          childList: true,
        });
      let shown: Shown = {
        document: readDocument(props.text ?? ""),
        revision: 0,
        uri: props.uri,
        placeholder: props.placeholder,
        fromTop: !!props.fromTop,
        ask: props.cells === "ask",
        paged,
        alone: context.state?.get("alone") === true,
        reading: context.reading || context.state?.get("reading") === true,
      };
      const cursor = { at: context.state?.get("cursor") as KeptSelection | undefined };
      const unkeep = [
        context.state?.keep("reading", () => (shown.reading && !context.reading) || undefined),
        context.state?.keep("alone", () => shown.alone || undefined),
        context.state?.keep("cursor", () => cursor.at),
      ];
      // the Markdown these blocks save as; someone else's changes may be ahead of it (`draft.text`)
      // while this one types
      let current = props.text ?? "";
      let typed = 0;
      let waiting: ReturnType<typeof setTimeout> | undefined;
      const draft = draftText(context, "text", current, () => catchUp());
      /** Shows what others wrote, once nobody has typed here for a moment. */
      const catchUp = () => {
        clearTimeout(waiting);
        const rest = typed + TYPING - Date.now();
        if (rest > 0) {
          waiting = setTimeout(catchUp, rest);
          return;
        }
        // what a field still holds first: it goes with the editor
        leaving.flush?.();
        if (draft.text === current) return;
        const before = shown.document.blocks;
        const document = readDocument(draft.text);
        const focused = element.contains(globalThis.document.activeElement);
        const own = (blocks: MarkdownDocument["blocks"]) =>
          blocks.filter((block) => !isProperties(block));
        const written = readDocument(current);
        current = draft.text;
        const taken = leaving.take?.(document, written);
        if (taken) shown = { ...shown, document: taken };
        else {
          cursor.at = cursor.at && moved(cursor.at, own(written.blocks), own(document.blocks));
          shown = { ...shown, document, revision: shown.revision + 1 };
        }
        render();
        if (focused && before.length)
          setTimeout(() => {
            const text = element.querySelector<HTMLElement>("[contenteditable=true]");
            if (!element.contains(globalThis.document.activeElement)) text?.focus();
          });
      };
      const leaving: Open = {};
      let source = props.source ?? "";
      let first = props.first === "yes";
      const render = () =>
        root.render(
          <RichText
            key={shown.revision}
            shown={shown}
            setReading={(reading) => {
              if (context.reading) return;
              leaving.flush?.();
              shown = { ...shown, reading };
              context.state?.changed();
              render();
            }}
            setAlone={(alone) => {
              shown = { ...shown, alone };
              context.state?.changed();
              besides();
              render();
            }}
            first={
              // there is no other to choose without one
              source
                ? {
                    on: first,
                    set: () =>
                      void context.run(SetSetting.id, {
                        key: MARKDOWN_EDITOR_SETTING,
                        value: `${ID}/editor`,
                      }),
                  }
                : undefined
            }
            leaving={leaving}
            cursor={cursor}
            context={context}
            onChange={(markdown) => {
              if (markdown === current) return;
              typed = Date.now();
              // over what others wrote meanwhile, not shown here yet
              draft.local(mergeTexts(current, draft.text, markdown));
              current = markdown;
            }}
            onSave={() => {
              draft.sent(() => context.action("save"));
            }}
            openSource={
              source
                ? () => {
                    leaving.flush?.();
                    draft.flush();
                    void context.run(OpenResource.id, { uri: props.uri, editor: source });
                  }
                : undefined
            }
          />,
        );
      besides();
      render();
      return {
        element,
        update(next) {
          if (setTexts(next.texts)) render();
          if (next.placeholder !== shown.placeholder || !!next.fromTop !== shown.fromTop) {
            shown = { ...shown, placeholder: next.placeholder ?? "", fromTop: !!next.fromTop };
            render();
          }
          if ((next.source ?? "") !== source || (next.first === "yes") !== first) {
            source = String(next.source ?? "");
            first = next.first === "yes";
            render();
          }
          // what is typed is a local edit from now on, not after its pause: it is not replaced
          leaving.flush?.();
          draft.remote(next.text ?? "");
        },
        dispose() {
          leaving.flush?.();
          draft.flush();
          draft.dispose();
          clearTimeout(waiting);
          for (const off of unkeep) off?.();
          closed.disconnect();
          stopPage?.();
          // not while React renders the page (a surface's update): after it
          queueMicrotask(() => root.unmount());
        },
      };
    },
    ["text", "uri", "placeholder", "fromTop", "cells", "source", "first", "page", "texts"],
  );
}
