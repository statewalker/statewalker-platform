// The client half of the Markdown fragment: the Markdown editor (CodeMirror with lang-markdown,
// one tab per file), its preview (one tab per file, live with the editor's unsaved text), the
// outline of the active Markdown file (right zone), and their commands. The views share state
// through ./store.js, inside this module. React and the client API come from the shell's import
// map; CodeMirror and marked are bundled here.
import { commands } from "@statewalker/client.core";
import {
  type MouseEvent,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { revealLine } from "../../text-editor/client/editor/codemirror.js";
import {
  FileEditor,
  type FileEditorOptions,
  saveCommand,
  targetSession,
} from "../../text-editor/client/editor/file-editor.js";
import { textIn, useLanguage } from "../../text-editor/client/editor/i18n.js";
import { basename, languageOf } from "../../text-editor/client/editor/languages.js";
import {
  FILES,
  OPEN_VIEW,
  READ,
  type ReadResult,
  uriOf,
  type ViewPanel,
  type ViewProps,
} from "../../text-editor/client/editor/panel.js";
import { SessionRegistry } from "../../text-editor/client/editor/session.js";
import { headingAt, parseOutline } from "./outline.js";
import { createRenderer } from "./render.js";
import { markdownStore } from "./store.js";

const MARKDOWN = "org.statewalker.markdown";
/** This fragment's texts in the interface language (its bundles in fragment.client.jsonc). */
const t = textIn(MARKDOWN);
const PREVIEW_VIEW = `${MARKDOWN}/preview`;
const OUTLINE_VIEW = `${MARKDOWN}/outline`;
const registry = new SessionRegistry();

const editorOptions: FileEditorOptions = {
  fragment: MARKDOWN,
  registry,
  language: languageOf("x.md", "text/markdown"),
  onText(session, text) {
    markdownStore.setText(session.uri, text, (line) => {
      if (session.view) revealLine(session.view, line);
    });
  },
  onCursor(session, line) {
    markdownStore.setCursor(session.uri, line - 1);
  },
  onActive(session) {
    markdownStore.setActive(session.uri);
  },
  onRename(session, from) {
    markdownStore.rename(from, session.uri);
  },
  onDispose(session) {
    markdownStore.forget(session.uri);
    if (markdownStore.active() === session.uri && !registry.all().some((s) => s !== session))
      markdownStore.setActive(undefined);
  },
};

export function MarkdownEditorView({ panel }: ViewProps) {
  return <FileEditor panel={panel} options={editorOptions} />;
}

/** Re-render on every change of the shared state. */
function useStore(): number {
  return useSyncExternalStore(markdownStore.subscribe, markdownStore.version);
}

/**
 * The text of `uri`: an open editor's (live), else the file's, read again when `reload` changes.
 */
function useMarkdownText(uri: string | undefined, reload: number) {
  useStore();
  const live = uri ? markdownStore.text(uri) : undefined;
  const [file, setFile] = useState<{ uri: string; text?: string; error?: string }>();
  useEffect(() => {
    if (!uri || live !== undefined) return;
    let current = true;
    commands
      .call<ReadResult>(READ, { uri, encoding: "text" })
      .then((read) => current && setFile({ uri, text: read.text ?? "" }))
      .catch(
        (error) =>
          current &&
          setFile({ uri, error: error instanceof Error ? error.message : String(error) }),
      );
    return () => {
      current = false;
    };
  }, [uri, live === undefined, reload]);
  if (live !== undefined) return { text: live };
  if (file?.uri !== uri) return { text: undefined };
  return file;
}

/** A counter bumped each time the panel becomes active (re-read a file shown without an editor). */
function useActivations(panel: ViewPanel, onActive?: () => void): number {
  const [count, setCount] = useState(0);
  const onActiveRef = useRef(onActive);
  onActiveRef.current = onActive;
  useEffect(
    () =>
      panel.onDidChangeActive((active) => {
        if (!active) return;
        setCount((n) => n + 1);
        onActiveRef.current?.();
      }),
    [panel],
  );
  return count;
}

/** github-like heading slugs, so `[x](#getting-started)` finds its heading. */
const slug = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");

export function MarkdownPreviewView({ panel }: ViewProps) {
  useLanguage();
  const uri = uriOf(panel);
  const activations = useActivations(panel, () => {
    if (uri) markdownStore.setActive(uri);
  });
  const { text, error } = useMarkdownText(uri, activations) as { text?: string; error?: string };
  const deferred = useDeferredValue(text);
  const render = useMemo(() => createRenderer(uri), [uri]);
  const html = useMemo(() => (deferred === undefined ? "" : render(deferred)), [deferred, render]);
  const body = useRef<HTMLDivElement>(null);

  // Images next to the document: read through org.statewalker.files, shown as data URLs.
  useEffect(() => {
    const root = body.current;
    if (!root) return;
    let current = true;
    for (const img of root.querySelectorAll<HTMLImageElement>("img[data-file-src]")) {
      const src = img.dataset.fileSrc;
      if (!src) continue;
      commands
        .call<ReadResult>(READ, { uri: src, encoding: "base64" })
        .then((read) => {
          if (current && read.base64) img.src = `data:${read.mimeType};base64,${read.base64}`;
        })
        .catch(() => undefined);
    }
    return () => {
      current = false;
    };
  }, [html]);

  // The outline asks for a heading: scroll to it.
  useEffect(() => {
    if (!uri) return;
    return markdownStore.onRevealHeading(uri, (heading) => {
      const target = body.current?.querySelectorAll("h1, h2, h3, h4, h5, h6")[heading];
      target?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }, [uri]);

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement).closest("a");
    if (!link) return;
    const file = link.dataset.fileUri;
    const href = link.getAttribute("href") ?? "";
    if (file) {
      event.preventDefault();
      void commands.call(`${FILES}/open`, { uri: file });
    } else if (href.startsWith("#")) {
      // The page's hash is the host's URL state: never navigate, scroll instead.
      event.preventDefault();
      const wanted = slug(decodeURIComponent(href.slice(1)));
      const heading = [...(body.current?.querySelectorAll("h1, h2, h3, h4, h5, h6") ?? [])].find(
        (h) => slug(h.textContent ?? "") === wanted,
      );
      heading?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  };

  return (
    <div className="h-full overflow-auto bg-background" data-testid="markdown-preview">
      {error ? (
        <div className="p-6 text-muted-foreground text-sm">
          {t(
            "editor.unreadable",
            { name: uri ? basename(uri) : "", error },
            "{name} cannot be read: {error}",
          )}
        </div>
      ) : (
        // Clicks on the rendered links are delegated here; the links themselves take the keyboard
        // (Enter on a focused link is a click). render.ts escapes raw HTML and keeps only safe URLs.
        // biome-ignore lint/a11y/noStaticElementInteractions: delegation of the links' clicks.
        // biome-ignore lint/a11y/useKeyWithClickEvents: the links handle the keyboard.
        <div
          ref={body}
          className="sw-markdown mx-auto max-w-3xl px-8 py-6"
          onClick={onClick}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </div>
  );
}

export function MarkdownOutlineView({ panel }: ViewProps) {
  useStore();
  useLanguage();
  const uri = markdownStore.active();
  const activations = useActivations(panel);
  const { text } = useMarkdownText(uri, activations) as { text?: string };
  const items = useMemo(() => (text === undefined ? [] : parseOutline(text)), [text]);
  const base = items.reduce((min, item) => Math.min(min, item.level), 6);
  const cursor = uri ? markdownStore.cursor(uri) : undefined;
  const current = cursor === undefined ? -1 : headingAt(items, cursor);

  if (!uri) {
    return (
      <div className="p-4 text-muted-foreground text-sm">
        {t("outline.none", {}, "Open a Markdown file to see its outline.")}
      </div>
    );
  }
  return (
    <div className="h-full overflow-auto py-1" data-testid="markdown-outline">
      {items.length === 0 ? (
        <div className="p-4 text-muted-foreground text-sm">
          {t("outline.empty", { name: basename(uri) }, "{name} has no headings.")}
        </div>
      ) : (
        <ul className="m-0 list-none p-0">
          {items.map((item, index) => (
            <li key={`${item.line}:${item.text}`}>
              <button
                type="button"
                title={item.text}
                aria-current={index === current ? "location" : undefined}
                onClick={() => markdownStore.reveal(uri, item.line, index)}
                className={`block w-full cursor-pointer truncate border-0 py-1 pr-3 text-left text-sm hover:bg-accent hover:text-accent-foreground ${
                  item.level === base ? "font-medium text-foreground" : "text-muted-foreground"
                } ${index === current ? "bg-primary/10" : "bg-transparent"}`}
                style={{ paddingLeft: `${12 + (item.level - base) * 12}px` }}
              >
                {item.text || t("outline.empty-heading", {}, "(empty heading)")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The Markdown file a command acts on: `uri`, else the active Markdown editor's, else the outline's. */
async function targetUri(uri?: string): Promise<string | undefined> {
  if (uri) return uri;
  return (await targetSession(registry))?.uri ?? markdownStore.active();
}

async function openPreviewIn(
  input: { uri?: string } | undefined,
  placement: Record<string, unknown>,
): Promise<{ id?: string }> {
  const uri = await targetUri(input?.uri);
  if (!uri) return {};
  return commands.call<{ id: string }>(OPEN_VIEW, {
    view: PREVIEW_VIEW,
    instance: uri,
    input: { uri },
    title: t("preview.title", { name: basename(uri) }, "Preview {name}"),
    ...placement,
  });
}

/** Open the preview of the active Markdown file (or `uri`) in the editor area. */
export const openPreview = (input?: { uri?: string }) => openPreviewIn(input, { zone: "center" });

/** Open the preview beside the editor. */
export const openPreviewToSide = (input?: { uri?: string }) =>
  openPreviewIn(input, { zone: "center", side: true });

/** Show the outline view (right zone). */
export async function showOutline(): Promise<{ id: string }> {
  const uri = await targetUri();
  if (uri) markdownStore.setActive(uri);
  return commands.call<{ id: string }>(OPEN_VIEW, { view: OUTLINE_VIEW, zone: "right" });
}

/** Save the active Markdown editor (or the panel `id` names). */
export const save = saveCommand(MARKDOWN, registry);
