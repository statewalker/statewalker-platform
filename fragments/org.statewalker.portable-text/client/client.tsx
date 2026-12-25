// The Portable Text fragment's client half: `RichTextEditor`, a rich-text editor of a Markdown
// file on @portabletext/editor. It is rendered with the page's React: the page and the client
// halves are one build, React one chunk of it. Its tools are in the page's toolbox and menus
// (./tools.tsx); the note's properties are lines above the text (./properties-view.tsx).
//
// The Markdown is the view object's draft field, shared by every connection: the editor's blocks
// are written back as Markdown after a pause in typing, the parts nobody edited letter for letter
// (./document.ts), and another connection's text replaces the blocks. Mod-S runs the object's
// `save`. The reading view (Ctrl+E) shows the same blocks, which nobody types in.

import {
  type Editor,
  EditorProvider,
  type PortableTextBlock,
  PortableTextEditable,
  useEditor,
} from "@portabletext/editor";
import { EditorRefPlugin, EventListenerPlugin, NodePlugin } from "@portabletext/editor/plugins";
import {
  type ClientRenderer,
  draftText,
  headingEntries,
  type InstanceContext,
} from "@statewalker/core.sdk/client";
import { OpenResource } from "@statewalker/system.files/api";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { RICH_TEXT_EDITOR, type RichTextEditorProps } from "../src/api.js";
import {
  frontMatter,
  isProperties,
  type MarkdownDocument,
  propertiesBlock,
  readDocument,
  writeDocument,
} from "./document.js";
import { Content, DocumentUri, nodes, Page } from "./nodes.js";
import { Properties } from "./properties-view.js";
import { schemaDefinition } from "./schema.js";
import { table } from "./table.js";
import { type Keys, PageTools } from "./tools.js";

/** The document's headings, in its order, each with its block's key. */
export function headingsOf(blocks: readonly PortableTextBlock[]) {
  return blocks.flatMap((b) => {
    const level = /^h([1-6])$/.exec(String(b.style ?? ""))?.[1];
    if (!level || !Array.isArray(b.children)) return [];
    const words = (b.children as { text?: unknown }[]).map((c) =>
      typeof c.text === "string" ? c.text : "",
    );
    return [{ key: b._key, level: Number(level), label: words.join("").trim() || "…" }];
  });
}

/** Tells the page the outline of what `editor` holds: its headings, and the one the cursor is
 * under. */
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
      const heading = headings[ids.indexOf(id)];
      const block = editor.getSnapshot().context.value.find((b) => b._key === heading?.key);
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
    },
  });
}

/** Opens what a link of the note at `uri` points to: the web in a new tab, a file in its editor. */
function follow(context: InstanceContext, uri: string, href: string) {
  if (/^(https?:|mailto:)/i.test(href)) {
    window.open(href, "_blank", "noopener,noreferrer");
    return;
  }
  if (!href || href.startsWith("#")) return;
  let target: URL;
  try {
    target = new URL(href, uri);
  } catch {
    return;
  }
  if (target.protocol !== "resource:") return;
  target.hash = "";
  void context.run(OpenResource.id, { uri: target.href });
}

interface Shown {
  document: MarkdownDocument;
  /** Bumped when the blocks come from elsewhere: the editor starts again with them. */
  revision: number;
  uri: string;
  placeholder: string;
  /** Whether the note is only read. It outlives another writer's text. */
  reading: boolean;
}

function RichText({
  shown,
  setReading,
  context,
  leaving,
  onChange,
  onSave,
}: {
  shown: Shown;
  setReading(on: boolean): void;
  /** Given what writes at once the edit still waiting for its pause: called as the editor closes. */
  leaving: { flush?(): void };
  context: InstanceContext;
  onChange(markdown: string): void;
  onSave(): void;
}) {
  const editor = useRef<Editor | null>(null);
  // the properties are not the editor's: they are written with its blocks
  const [first] = useState(() => shown.document.blocks.find(isProperties));
  const [properties, setProperties] = useState(() => frontMatter(first));
  const front = useRef(first);
  const [adding, setAdding] = useState(false);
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
  // the outline too, after a pause: of a change from anywhere, and of the cursor's moves
  const outlined = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const outline = () => {
    clearTimeout(outlined.current);
    outlined.current = setTimeout(() => {
      if (editor.current) publishOutline(editor.current, context);
    }, 150);
  };
  // An editor belongs to the document it was started with (RichText's key): once another writer's
  // text has replaced it, what it still reports is dropped, never saved over that text.
  const gone = useRef(false);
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
  const [page] = useState(() => ({
    follow: (href: string) => follow(context, shown.uri, href),
  }));
  return (
    <div
      className="sw-fill flex min-h-64 flex-col overflow-hidden bg-background"
      data-testid="portable-text-editor"
      data-reading={reading || undefined}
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
          <Page.Provider value={{ ...page, reading }}>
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
                  if (/^(ready|operation|mutation|selection|value changed)$/.test(event.type))
                    outline();
                  if (event.type === "mutation") changed();
                  else if (event.type === "operation" && event.origin === "local") changed();
                }}
              />
              <NodePlugin nodes={nodes} />
              <table.Plugin />
              <Mode reading={reading} />
              <PageTools
                context={context}
                reading={reading}
                setReading={setReading}
                addProperty={() => setAdding(true)}
                onSave={save}
                keys={keys}
              />
              <div className="min-h-0 flex-1 overflow-auto">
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
                    }}
                  />
                  <PortableTextEditable
                    className="sw-pt flex-1 outline-none"
                    data-testid="pt-editable"
                    spellCheck={!reading}
                    renderPlaceholder={() => (
                      <span className="text-muted-foreground">{shown.placeholder}</span>
                    )}
                  />
                </div>
              </div>
            </EditorProvider>
          </Page.Provider>
        </DocumentUri.Provider>
      </Content.Provider>
    </div>
  );
}

/** Whether a key goes to a field (a property, a code block) or to the note's text. */
function typedIn(target: EventTarget): "field" | "text" | undefined {
  if (!(target instanceof HTMLElement)) return undefined;
  if (target.closest("input, textarea")) return "field";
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

export function activate(renderer: ClientRenderer): void {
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
        reading: false,
      };
      // the Markdown these blocks save as
      let current = props.text ?? "";
      const draft = draftText(context, "text", props.text ?? "", (text) => {
        if (text === current) return;
        current = text;
        shown = { ...shown, document: readDocument(text), revision: shown.revision + 1 };
        render();
      });
      const leaving: { flush?(): void } = {};
      const render = () =>
        root.render(
          <RichText
            key={shown.revision}
            shown={shown}
            setReading={(reading) => {
              leaving.flush?.();
              shown = { ...shown, reading };
              render();
            }}
            leaving={leaving}
            context={context}
            onChange={(markdown) => {
              if (markdown === current) return;
              current = markdown;
              draft.local(markdown);
            }}
            onSave={() => {
              draft.flush();
              context.action("save");
            }}
          />,
        );
      render();
      return {
        element,
        update(next) {
          if (next.placeholder !== shown.placeholder) {
            shown = { ...shown, placeholder: next.placeholder ?? "" };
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
          // not while React renders the page (a surface's update): after it
          queueMicrotask(() => root.unmount());
        },
      };
    },
    ["text", "uri", "placeholder"],
  );
}
