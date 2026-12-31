// The Portable Text fragment's client half: `RichTextEditor`, a rich-text editor of a Markdown
// file on @portabletext/editor. It is rendered with the page's React: the page and the client
// halves are one build, React one chunk of it. Its tools are in the page's toolbox and menus
// (./tools.tsx); the note's properties are lines above the text (./properties-view.tsx).
//
// The Markdown is the view object's draft field, shared by every connection: the editor's blocks
// are written back as Markdown after a pause in typing, the parts nobody edited letter for letter
// (./document.ts), and another connection's text replaces the blocks. Mod-S runs the object's
// `save`. The reading view (Ctrl+E) shows the same blocks, which nobody types in.

import { type Editor, EditorProvider, PortableTextEditable, useEditor } from "@portabletext/editor";
import { EditorRefPlugin, EventListenerPlugin, NodePlugin } from "@portabletext/editor/plugins";
import {
  type ClientRenderer,
  draftText,
  headingEntries,
  type InstanceContext,
  mergeTexts,
} from "@statewalker/core.sdk/client";
import { headingAt, isNote, slugsOf } from "@statewalker/system.files/addresses";
import { OpenResource } from "@statewalker/system.files/api";
import { provideCells } from "@statewalker/system.files/cells";
import { labelOf } from "@statewalker/system.files/code-editor";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { RICH_TEXT_EDITOR, type RichTextEditorProps } from "../src/api.js";
import { CellsOfNote, type CellsState, type Tell } from "./cells/page.js";
import { drawCells } from "./cells/preview.js";
import {
  frontMatter,
  headingsOf,
  isProperties,
  type MarkdownDocument,
  propertiesBlock,
  readDocument,
  writeDocument,
} from "./document.js";
import { Links, partIn } from "./links.js";
import { blocksToMarkdown } from "./markdown.js";
import { nodes, Page } from "./nodes.js";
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
import { type Keys, PageTools } from "./tools.js";

/** Tells the page the outline of what `editor` holds (its headings, and the one the cursor is
 * under), and how to go to one of its sections. */
export function publishOutline(
  editor: Pick<Editor, "getSnapshot" | "send" | "dom">,
  context: InstanceContext,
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
  context.places?.(({ section }) => {
    if (section === undefined) return;
    const now = editor.getSnapshot().context.value;
    const keys = new Set(headingsOf(now).map((h) => h.key));
    const headings = now.filter((b) => keys.has(b._key));
    // a section's key is of its heading's source
    const sources = headings.map((b) => blocksToMarkdown([b]).replace(/^#+\s*/, ""));
    goTo(editor, section ? headings[headingAt(section, sources)]?._key : now[0]?._key);
  });
}

/** Puts the cursor on the block `key`, and shows it. */
function goTo(editor: Pick<Editor, "getSnapshot" | "send" | "dom">, key: string | undefined) {
  const block = editor.getSnapshot().context.value.find((b) => b._key === key);
  if (!block) return;
  const child = (block.children as { _key: string }[])[0]?._key;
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
  /** Whether the note is only read. It outlives another writer's text. */
  reading: boolean;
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
}: {
  shown: Shown;
  setReading(on: boolean): void;
  /** Given what writes at once the edit still waiting for its pause: called as the editor closes. */
  leaving: { flush?(): void };
  /** Where the cursor is, in this text; the editor starts there. */
  cursor: { at?: KeptSelection | undefined };
  context: InstanceContext;
  onChange(markdown: string): void;
  onSave(): void;
  openSource?: () => void;
}) {
  const editor = useRef<Editor | null>(null);
  // the properties are not the editor's: they are written with its blocks
  const [first] = useState(() => shown.document.blocks.find(isProperties));
  const [properties, setProperties] = useState(() => frontMatter(first));
  const front = useRef(first);
  const [adding, setAdding] = useState(false);
  const [cells, setCells] = useState<CellsState>();
  const [codes, setCodes] = useState(false);
  const keys = useRef<Keys>({}).current;
  const { reading } = shown;
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // after a burst of operations, the editor's value as Markdown (a toolbar change makes no
  // mutation event until the next typing, so operations are watched too)
  const write = () => {
    clearTimeout(pending.current);
    pending.current = undefined;
    const value = editor.current?.getSnapshot().context.value;
    const top = front.current;
    if (value) onChange(writeDocument(shown.document, top ? [top, ...value] : value));
  };
  const changed = () => {
    clearTimeout(pending.current);
    pending.current = setTimeout(write, 150);
  };
  leaving.flush = () => pending.current !== undefined && write();
  /** Tells the note's cells what it holds. */
  const tell = useRef<Tell>(undefined);
  // the outline and the cells too, after a pause: of a change from anywhere, and of the cursor's
  // moves
  const outlined = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const outline = () => {
    clearTimeout(outlined.current);
    outlined.current = setTimeout(() => {
      if (!editor.current) return;
      publishOutline(editor.current, context);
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
  return (
    <div
      className="sw-fill flex min-h-64 flex-col overflow-hidden bg-background"
      data-testid="portable-text-editor"
      data-reading={reading || undefined}
      onPointerDownCapture={() => {
        pressed.current = true;
        addEventListener("pointerup", () => (pressed.current = false), { once: true });
      }}
      onKeyDownCapture={(e) => {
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
            <Page.Provider value={{ follow: card.follow, rest: card.rest, reading }}>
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
                {reading ? null : <Suggestions links={links} />}
                {edited ? (
                  <LinkField edited={edited} links={links} close={() => setEdited(undefined)} />
                ) : null}
                {card.element}
                <PageTools
                  context={context}
                  reading={reading}
                  setReading={setReading}
                  addProperty={() => setAdding(true)}
                  editLink={() => editor.current && setEdited(editedLink(editor.current))}
                  onSave={save}
                  openSource={openSource}
                  cells={cells}
                  codes={codes}
                  setCodes={setCodes}
                  keys={keys}
                />
                <div className="min-h-0 flex-1 overflow-auto">
                  <CellsOfNote ask={shown.ask} tell={tell} codes={codes} onState={setCells}>
                    <div className="mx-auto flex min-h-full max-w-3xl flex-col px-8 py-6">
                      <Properties
                        markdown={properties}
                        reading={reading}
                        adding={adding}
                        setAdding={setAdding}
                        onChange={(markdown) => {
                          front.current = markdown
                            ? propertiesBlock(markdown, front.current)
                            : undefined;
                          setProperties(markdown);
                          changed();
                          outline();
                        }}
                      />
                      <PortableTextEditable
                        className="sw-pt flex-1 outline-none"
                        data-testid="pt-editable"
                        aria-label={labelOf(uri)}
                        spellCheck={!reading}
                        renderPlaceholder={() => (
                          <span className="text-muted-foreground">{shown.placeholder}</span>
                        )}
                      />
                    </div>
                  </CellsOfNote>
                </div>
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
        await links.open(found.place.uri, newTab);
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

/** How long after a key others' changes wait to be shown. */
const TYPING = 1500;

export function activate(renderer: ClientRenderer): void {
  provideCells(drawCells);
  renderer.define(
    RICH_TEXT_EDITOR,
    (props: RichTextEditorProps, context) => {
      const element = document.createElement("div");
      const root = createRoot(element);
      let shown: Shown = {
        document: readDocument(props.text ?? ""),
        revision: 0,
        uri: props.uri,
        placeholder: props.placeholder,
        fromTop: !!props.fromTop,
        ask: props.cells === "ask",
        reading: context.reading || context.state?.get("reading") === true,
      };
      const cursor = { at: context.state?.get("cursor") as KeptSelection | undefined };
      const unkeep = [
        context.state?.keep("reading", () => (shown.reading && !context.reading) || undefined),
        context.state?.keep("cursor", () => cursor.at),
      ];
      // the Markdown these blocks save as; someone else's changes may be ahead of it (`draft.text`)
      // while this one types: drawing them makes the editor anew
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
        const own = (blocks: typeof before) => blocks.filter((block) => !isProperties(block));
        cursor.at =
          cursor.at && moved(cursor.at, own(readDocument(current).blocks), own(document.blocks));
        current = draft.text;
        shown = { ...shown, document, revision: shown.revision + 1 };
        render();
        if (focused && before.length)
          setTimeout(() => {
            const text = element.querySelector<HTMLElement>("[contenteditable=true]");
            if (!element.contains(globalThis.document.activeElement)) text?.focus();
          });
      };
      const leaving: { flush?(): void } = {};
      let source = props.source ?? "";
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
      render();
      return {
        element,
        update(next) {
          if (next.placeholder !== shown.placeholder || !!next.fromTop !== shown.fromTop) {
            shown = { ...shown, placeholder: next.placeholder ?? "", fromTop: !!next.fromTop };
            render();
          }
          if ((next.source ?? "") !== source) {
            source = String(next.source ?? "");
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
          // not while React renders the page (a surface's update): after it
          queueMicrotask(() => root.unmount());
        },
      };
    },
    ["text", "uri", "placeholder", "fromTop", "cells", "source"],
  );
}
