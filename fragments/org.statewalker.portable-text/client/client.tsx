// The Portable Text fragment's client half: `RichTextEditor`, a rich-text editor of a Markdown
// file on @portabletext/editor, under apps/files' toolbar (./toolbar.tsx). It is rendered with
// the page's React: the page and the client halves are one build, React one chunk of it.
//
// The Markdown is the view object's draft field, shared by every connection: the editor's blocks
// are written back as Markdown (@portabletext/markdown, ./markdown.ts) after a pause in typing,
// and another connection's text replaces the blocks (unless it is the same document spelled the
// way these blocks save it). Mod-S runs the object's `save`.
//
// Source: statewalker-platform apps/files fragments/org.statewalker.portable-text/client/index.tsx. Dropped: the
// status bar's style and word count, the dirty marker and "Save changes?" (the draft is shared and
// outlives the tab), re-reading on activation (a write reloads the object).

import {
  type Editor,
  EditorProvider,
  type PortableTextBlock,
  PortableTextEditable,
} from "@portabletext/editor";
import { EditorRefPlugin, EventListenerPlugin, NodePlugin } from "@portabletext/editor/plugins";
import {
  type ClientRenderer,
  draftText,
  type InstanceContext,
} from "@statewalker/core.kernel/client";
import { useRef } from "react";
import { createRoot } from "react-dom/client";
import { RICH_TEXT_EDITOR, type RichTextEditorProps } from "../src/api.js";
import { blocksToMarkdown, markdownToBlocks, normalizeMarkdown } from "./markdown.js";
import { Content, DocumentUri, nodes } from "./nodes.js";
import { schemaDefinition } from "./schema.js";
import { Toolbar } from "./toolbar.js";

interface Shown {
  blocks: PortableTextBlock[];
  /** Bumped when the blocks come from elsewhere: the editor starts again with them. */
  revision: number;
  uri: string;
  placeholder: string;
}

function RichText({
  shown,
  context,
  onChange,
  onSave,
}: {
  shown: Shown;
  context: InstanceContext;
  onChange(markdown: string): void;
  onSave(): void;
}) {
  const editor = useRef<Editor | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // after a burst of operations, the editor's value as Markdown (a toolbar change makes no
  // mutation event until the next typing, so operations are watched too)
  const changed = () => {
    clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      const value = editor.current?.getSnapshot().context.value;
      if (value) onChange(blocksToMarkdown(value));
    }, 150);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Mod-S inside the editor saves
    <div
      className="flex h-[calc(100dvh-13rem)] min-h-64 flex-col overflow-hidden rounded-md border bg-background"
      data-testid="portable-text-editor"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          clearTimeout(pending.current);
          const value = editor.current?.getSnapshot().context.value;
          if (value) onChange(blocksToMarkdown(value));
          onSave();
        }
      }}
    >
      <Content.Provider value={context.content}>
        <DocumentUri.Provider value={shown.uri}>
          <EditorProvider
            key={shown.revision}
            initialConfig={{ schemaDefinition, initialValue: shown.blocks }}
          >
            <EditorRefPlugin ref={editor} />
            <EventListenerPlugin
              on={(event) => {
                if (event.type === "mutation") changed();
                else if (event.type === "operation" && event.origin === "local") changed();
              }}
            />
            <NodePlugin nodes={nodes} />
            <div className="border-b">
              <Toolbar />
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <PortableTextEditable
                className="sw-pt mx-auto min-h-full max-w-3xl px-8 py-6 outline-none"
                data-testid="pt-editable"
                spellCheck
                renderPlaceholder={() => (
                  <span className="text-muted-foreground">{shown.placeholder}</span>
                )}
              />
            </div>
          </EditorProvider>
        </DocumentUri.Provider>
      </Content.Provider>
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    RICH_TEXT_EDITOR,
    (props: RichTextEditorProps, context) => {
      const element = document.createElement("div");
      const root = createRoot(element);
      let shown: Shown = {
        blocks: markdownToBlocks(props.text ?? ""),
        revision: 0,
        uri: props.uri,
        placeholder: props.placeholder,
      };
      // the Markdown these blocks save as: a text spelled otherwise but the same is no change
      let current = normalizeMarkdown(props.text ?? "");
      const draft = draftText(context, "text", props.text ?? "", (text) => {
        if (normalizeMarkdown(text) === current) return;
        current = normalizeMarkdown(text);
        shown = { ...shown, blocks: markdownToBlocks(text), revision: shown.revision + 1 };
        render();
      });
      const render = () =>
        root.render(
          <RichText
            shown={shown}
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
          draft.remote(next.text ?? "");
        },
        dispose() {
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
