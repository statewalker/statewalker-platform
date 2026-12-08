// The editor panel the text and Markdown editors share: it reads its file through
// org.statewalker.fragment-files, edits it in CodeMirror, marks the tab dirty, sets the status bar's
// context keys (line, column, language), asks "Save changes?" before a dirty tab closes, and
// re-reads the file when the tab comes back and the file changed meanwhile (unless it is dirty).
import {
  commands,
  dialogs,
  type ListViewsResult,
  notifications,
  type ViewPanel,
} from "@statewalker/client.core";
import { useEffect, useRef, useState } from "react";
import {
  CODEMIRROR_PHRASES,
  createEditor,
  phrasesOf,
  replaceText,
  setPhrases,
} from "./codemirror.js";
import { onLanguage, textIn, useLanguage } from "./i18n.js";
import { basename, type EditorLanguage, languageOf } from "./languages.js";
import { LIST_VIEWS, READ, type ReadResult, STAT, uriOf, WRITE } from "./panel.js";
import { closeDecision, EditorSession, type SessionRegistry } from "./session.js";

/** What an editor fragment gives the shared panel. */
export interface FileEditorOptions {
  /** The fragment's id: its `save-changes` dialog and `save-failed` notification live there. */
  readonly fragment: string;
  readonly registry: SessionRegistry;
  /** The language to edit in; from the file's name and MIME type by default. */
  readonly language?: EditorLanguage;
  /** Called with the text after every change, and once loaded (the Markdown preview follows it). */
  onText?(session: EditorSession, text: string): void;
  /** Called when the cursor moves: its 1-based line. */
  onCursor?(session: EditorSession, line: number): void;
  /** Called when the panel becomes active, and when its editor is ready. */
  onActive?(session: EditorSession): void;
  /** Called after a rename moved the panel to another file (`session.uri` is the new one). */
  onRename?(session: EditorSession, from: string): void;
  /** Called when the panel goes away. */
  onDispose?(session: EditorSession): void;
}

/** Write a session's text to its file; the tab is clean afterwards. */
export async function saveSession(session: EditorSession, fragment: string): Promise<boolean> {
  const text = session.text();
  try {
    const { mtime } = await commands.call<{ mtime: number }>(WRITE, { uri: session.uri, text });
    session.saved = text;
    session.mtime = mtime;
    session.panel.setDirty(session.dirty());
    return true;
  } catch (error) {
    void notifications.show(`${fragment}/save-failed`, {
      name: basename(session.uri),
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** The session a command acts on: the panel `id` names, else the active editor of the fragment. */
export async function targetSession(
  registry: SessionRegistry,
  id?: string,
): Promise<EditorSession | undefined> {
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

/** A fragment's `save` command: `{ id? }` → `{ saved, uri? }`. */
export function saveCommand(fragment: string, registry: SessionRegistry) {
  return async (input?: { id?: string }): Promise<{ saved: boolean; uri?: string }> => {
    const session = await targetSession(registry, input?.id);
    if (!session) return { saved: false };
    return { saved: await saveSession(session, fragment), uri: session.uri };
  };
}

/** A language's name in the status bar, in the interface language (`languages.<id>`). */
function languageName(fragment: string, language: EditorLanguage): string {
  return textIn(fragment)(`languages.${language.id}`, {}, language.name);
}

/** CodeMirror's search panel texts in the interface language (`codemirror.<key>`). */
function editorPhrases(fragment: string): Record<string, string> {
  const t = textIn(fragment);
  return phrasesOf(
    Object.fromEntries(
      Object.entries(CODEMIRROR_PHRASES).map(([key, english]) => [
        key,
        t(`codemirror.${key}`, {}, english),
      ]),
    ),
  );
}

type Status = { readonly kind: "loading" } | { readonly kind: "error"; readonly message: string };

export function FileEditor({
  panel,
  options,
}: {
  readonly panel: ViewPanel;
  readonly options: FileEditorOptions;
}) {
  const uri = uriOf(panel);
  const host = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<EditorSession | undefined>(undefined);
  const [status, setStatus] = useState<Status | undefined>({ kind: "loading" });
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useLanguage();
  const t = textIn(options.fragment);

  // A rename (update-view) changes the input's uri: the same session, a new file name.
  useEffect(() => {
    const session = sessionRef.current;
    if (session && uri && session.uri !== uri) {
      const from = session.uri;
      session.uri = uri;
      optionsRef.current.onRename?.(session, from);
      const language = optionsRef.current.language ?? languageOf(uri, session.mimeType);
      panel.setContext({ language: languageName(optionsRef.current.fragment, language) });
    }
  }, [uri, panel]);

  const refreshRef = useRef<() => Promise<void>>(async () => undefined);

  // The session and its editor live as long as the panel's component (one per file). Created once;
  // a rename keeps it (the effect above). Calls go through `session.panel`, the current panel.
  useEffect(() => {
    if (!uri) {
      setStatus({ kind: "error", message: t("editor.no-file", {}, "No file to open.") });
      return;
    }
    const opts = optionsRef.current;
    const session = new EditorSession(panel, uri);
    sessionRef.current = session;
    const unregister = opts.registry.add(session);
    let disposed = false;

    const setCursor = (line: number, column: number) => {
      session.panel.setContext({ line, column });
      optionsRef.current.onCursor?.(session, line);
    };

    const load = async () => {
      setStatus({ kind: "loading" });
      try {
        const read = await commands.call<ReadResult>(READ, { uri: session.uri, encoding: "text" });
        if (disposed) return;
        const text = read.text ?? "";
        session.saved = text;
        session.mtime = read.mtime;
        session.mimeType = read.mimeType;
        const language = opts.language ?? languageOf(session.uri, read.mimeType);
        session.panel.setContext({
          language: languageName(optionsRef.current.fragment, language),
          encoding: "UTF-8",
          eol: "LF",
        });
        setStatus(undefined);
        if (!host.current) return;
        session.view = createEditor(host.current, text, language, {
          onChange: (next) => {
            session.panel.setDirty(next !== session.saved);
            optionsRef.current.onText?.(session, next);
          },
          onCursor: setCursor,
          phrases: () => editorPhrases(optionsRef.current.fragment),
        });
        opts.onText?.(session, text);
        setCursor(1, 1);
        if (session.panel.isActive()) {
          // The load ends later: take the focus only if nothing else holds it (an open menu would
          // close otherwise).
          const focused = document.activeElement;
          if (
            !focused ||
            focused === document.body ||
            session.view.dom.parentElement?.contains(focused)
          )
            session.view.focus();
          opts.onActive?.(session);
        }
      } catch (error) {
        if (disposed) return;
        setStatus({
          kind: "error",
          message: textIn(opts.fragment)(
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
      if (!session.view || session.dirty()) return;
      try {
        const stat = await commands.call<{ exists?: false; mtime?: number }>(STAT, {
          uri: session.uri,
        });
        if (stat.exists === false || stat.mtime === undefined || stat.mtime === session.mtime)
          return;
        const read = await commands.call<ReadResult>(READ, { uri: session.uri, encoding: "text" });
        if (disposed || !session.view || session.dirty()) return;
        session.saved = read.text ?? "";
        session.mtime = read.mtime;
        replaceText(session.view, session.saved);
        session.panel.setDirty(false);
      } catch {
        // Not readable now: keep what is shown.
      }
    };

    // Another interface language: the status bar's language name in it.
    const offLanguage = onLanguage(() => {
      if (!session.view) return;
      const language = optionsRef.current.language ?? languageOf(session.uri, session.mimeType);
      session.panel.setContext({ language: languageName(optionsRef.current.fragment, language) });
      setPhrases(session.view, editorPhrases(optionsRef.current.fragment));
    });

    void load();
    return () => {
      disposed = true;
      offLanguage();
      unregister();
      optionsRef.current.onDispose?.(session);
      session.view?.destroy();
      session.view = undefined;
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
      optionsRef.current.onActive?.(session);
      session.view?.focus();
      void refreshRef.current();
    });
    const offClose = panel.onWillClose(async () => {
      if (!session.dirty()) return true;
      const answer = await dialogs.show(`${optionsRef.current.fragment}/save-changes`, {
        name: basename(session.uri),
      });
      switch (closeDecision(answer.action)) {
        case "save":
          return saveSession(session, optionsRef.current.fragment);
        case "discard":
          // The preview of a discarded edit shows the file again.
          optionsRef.current.onText?.(session, session.saved);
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

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col bg-background">
      <div ref={host} className="min-h-0 flex-1 overflow-hidden" data-testid="code-editor" />
      {status && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-muted-foreground text-sm">
          {status.kind === "loading" ? t("editor.loading", {}, "Loading…") : status.message}
        </div>
      )}
    </div>
  );
}
