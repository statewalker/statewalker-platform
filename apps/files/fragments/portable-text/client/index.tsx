// The client half of the PortableText fragment: a rich-text (WYSIWYG) editor for Markdown files on
// @portabletext/editor, one tab per file. It reads the file through org.statewalker.files, turns
// the Markdown into PortableText blocks (@portabletext/markdown), edits them under a toolbar
// (@portabletext/toolbar's hooks, shadcn buttons), marks the tab dirty, sets the status bar's
// context keys, saves the blocks back as Markdown (Ctrl+S, its `save` command), asks "Save
// changes?" before a dirty tab closes, and re-reads a clean file that changed while its tab was
// away. React and the client API come from the shell's import map; the PortableText packages
// are bundled here.
import {
  type Editor,
  EditorProvider,
  type PortableTextBlock,
  PortableTextEditable,
  useEditor,
  useEditorSelector,
} from "@portabletext/editor";
import { EditorRefPlugin, EventListenerPlugin, NodePlugin } from "@portabletext/editor/plugins";
import { getActiveStyle } from "@portabletext/editor/selectors";
import {
  commands,
  dialogs,
  type ListViewsResult,
  notifications,
  type ViewPanel,
  type ViewProps,
} from "@statewalker/client.core";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../text-editor/client/editor/i18n.js";
import { basename } from "../../text-editor/client/editor/languages.js";
import {
  LIST_VIEWS,
  READ,
  type ReadResult,
  STAT,
  uriOf,
  WRITE,
} from "../../text-editor/client/editor/panel.js";
import { closeDecision } from "../../text-editor/client/editor/session.js";
import { markdownToBlocks } from "./markdown.js";
import { DocumentUri, nodes } from "./nodes.js";
import { schemaDefinition } from "./schema.js";
import { countWords, RichTextRegistry, RichTextSession } from "./session.js";
import { schemaTitle, Toolbar, t } from "./toolbar.js";

const FRAGMENT = "org.statewalker.portable-text";
const registry = new RichTextRegistry();

const STYLE_TITLES = new Map<string, string>(
  schemaDefinition.styles.map((style) => [style.name, style.title]),
);

/** Write a session's Markdown to its file; the tab is clean afterwards. */
async function saveSession(session: RichTextSession): Promise<boolean> {
  const text = session.markdown();
  try {
    const { mtime } = await commands.call<{ mtime: number }>(WRITE, { uri: session.uri, text });
    session.saved = text;
    session.mtime = mtime;
    session.panel.setDirty(session.dirty());
    return true;
  } catch (error) {
    void notifications.show(`${FRAGMENT}/save-failed`, {
      name: basename(session.uri),
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** The session a command acts on: the panel `id` names, else the active rich-text editor. */
async function targetSession(id?: string): Promise<RichTextSession | undefined> {
  if (id) return registry.get(id);
  const active = registry.active();
  if (active) return active;
  try {
    const listed = await commands.call<ListViewsResult>(LIST_VIEWS, {});
    return listed.active ? registry.get(listed.active) : undefined;
  } catch {
    return undefined;
  }
}

/** Save the active rich-text editor's file (or the panel `id` names). */
export async function save(input?: { id?: string }): Promise<{ saved: boolean; uri?: string }> {
  const session = await targetSession(input?.id);
  if (!session) return { saved: false };
  return { saved: await saveSession(session), uri: session.uri };
}

/** Open the active rich-text editor's file in the Markdown source editor. */
export async function openSource(input?: { uri?: string }): Promise<{ id?: string }> {
  const uri = input?.uri ?? (await targetSession())?.uri;
  if (!uri) return {};
  return commands.call<{ id: string }>("org.statewalker.files/open", { uri, editor: "markdown" });
}

/** The status bar's block style: the focused block's style, kept on the panel's context. */
function StatusPlugin({ panel }: { panel: ViewPanel }) {
  const editor = useEditor();
  const style = useEditorSelector(editor, getActiveStyle);
  const language = useLanguage();
  useEffect(() => {
    void language;
    panel.setContext({
      blockStyle: style
        ? schemaTitle({ name: style, title: STYLE_TITLES.get(style) ?? style }, "style")
        : undefined,
    });
  }, [panel, style, language]);
  return null;
}

type Loaded = { readonly blocks: PortableTextBlock[]; readonly revision: number };
type Status =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | ({ readonly kind: "ready" } & Loaded);

export function RichTextEditorView({ panel }: ViewProps) {
  const uri = uriOf(panel);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const sessionRef = useRef<RichTextSession | undefined>(undefined);
  const editorRef = useRef<Editor | null>(null);
  const refreshRef = useRef<() => Promise<void>>(async () => undefined);

  // A rename (update-view) changes the input's uri: the same session, a new file name.
  useEffect(() => {
    const session = sessionRef.current;
    if (session && uri && session.uri !== uri) session.uri = uri;
  }, [uri]);

  // The session lives as long as the panel's component (one per file).
  useEffect(() => {
    if (!uri) {
      setStatus({ kind: "error", message: t("editor.no-file", {}, "No file to open.") });
      return;
    }
    const session = new RichTextSession(panel, uri);
    sessionRef.current = session;
    session.current = () => editorRef.current?.getSnapshot().context.value;
    const unregister = registry.add(session);
    let disposed = false;
    let revision = 0;

    const show = (text: string, mtime: number) => {
      const blocks = markdownToBlocks(text);
      session.blocks = blocks;
      session.mtime = mtime;
      // What these blocks save as: an untouched document is clean, whatever its spelling.
      session.current = undefined;
      session.saved = session.markdown();
      session.current = () => editorRef.current?.getSnapshot().context.value;
      session.panel.setDirty(false);
      session.panel.setContext({
        language: "Markdown",
        encoding: "UTF-8",
        words: countWords(blocks),
      });
      revision++;
      setStatus({ kind: "ready", blocks, revision });
    };

    const load = async () => {
      setStatus({ kind: "loading" });
      try {
        const read = await commands.call<ReadResult>(READ, { uri: session.uri, encoding: "text" });
        if (disposed) return;
        show(read.text ?? "", read.mtime);
      } catch (error) {
        if (disposed) return;
        setStatus({
          kind: "error",
          message: t(
            "editor.unreadable",
            {
              name: basename(session.uri),
              error: error instanceof Error ? error.message : String(error),
            },
            "{name} cannot be read: {error}",
          ),
        });
      }
    };

    // Back to the tab: re-read a clean file that changed on disk (another tab saved it).
    refreshRef.current = async () => {
      if (session.dirty()) return;
      try {
        const stat = await commands.call<{ exists?: false; mtime?: number }>(STAT, {
          uri: session.uri,
        });
        if (stat.exists === false || stat.mtime === undefined || stat.mtime === session.mtime)
          return;
        const read = await commands.call<ReadResult>(READ, { uri: session.uri, encoding: "text" });
        if (disposed || session.dirty()) return;
        show(read.text ?? "", read.mtime);
      } catch {
        // Not readable now: keep what is shown.
      }
    };

    void load();
    return () => {
      disposed = true;
      unregister();
      sessionRef.current = undefined;
    };
  }, []);

  // The panel's events, on the current panel object.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    session.panel = panel;
    const offActive = panel.onDidChangeActive((active) => {
      if (!active) return;
      editorRef.current?.send({ type: "focus" });
      void refreshRef.current();
    });
    const offClose = panel.onWillClose(async () => {
      if (!session.dirty()) return true;
      const answer = await dialogs.show(`${FRAGMENT}/save-changes`, {
        name: basename(session.uri),
      });
      switch (closeDecision(answer.action)) {
        case "save":
          return saveSession(session);
        case "discard":
          return true;
        default:
          return false;
      }
    });
    return () => {
      offActive();
      offClose();
    };
  }, [panel]);

  // Edits: the tab's dirty marker and the word count follow the editor's value, checked once
  // per burst of operations (mutation events are held back until the user typed, so a change
  // made from the toolbar alone, like a code block's, would be missed).
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  const onChange = (value?: PortableTextBlock[]) => {
    const session = sessionRef.current;
    if (!session) return;
    if (value) session.blocks = value;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      const blocks = session.current?.() ?? session.blocks;
      session.blocks = blocks;
      session.panel.setDirty(session.dirty());
      session.panel.setContext({ words: countWords(blocks) });
    }, 120);
  };

  return (
    <div
      className="relative flex h-full min-h-0 w-full flex-col bg-background"
      data-testid="portable-text-editor"
    >
      {status.kind === "ready" ? (
        <DocumentUri.Provider value={uri}>
          <EditorProvider
            key={status.revision}
            initialConfig={{ schemaDefinition, initialValue: status.blocks }}
          >
            <EditorRefPlugin ref={editorRef} />
            <EventListenerPlugin
              on={(event) => {
                if (event.type === "mutation") onChange(event.value);
                else if (event.type === "operation" && event.origin === "local") onChange();
                else if (event.type === "ready" && panel.isActive())
                  editorRef.current?.send({ type: "focus" });
              }}
            />
            <NodePlugin nodes={nodes} />
            <StatusPlugin panel={panel} />
            <Toolbar />
            <div className="min-h-0 flex-1 overflow-auto">
              <PortableTextEditable
                className="sw-pt mx-auto min-h-full max-w-3xl px-8 py-6 outline-none"
                data-testid="pt-editable"
                spellCheck
                renderPlaceholder={() => (
                  <span className="text-muted-foreground">
                    {t("editor.placeholder", {}, "Start writing…")}
                  </span>
                )}
              />
            </div>
          </EditorProvider>
        </DocumentUri.Provider>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-muted-foreground text-sm">
          {status.kind === "loading" ? t("editor.loading", {}, "Loading…") : status.message}
        </div>
      )}
    </div>
  );
}
