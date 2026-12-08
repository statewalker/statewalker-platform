// CodeMirror 6 as the files demo's editors use it: line numbers, the active line, history,
// search, bracket matching, a syntax mode per language, and a theme drawn from the shadcn tokens
// (light and dark follow the shell's `.dark`, through the CSS variables code.css defines).
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { EditorLanguage } from "./languages.js";

/**
 * The syntax mode of a language, loaded on demand (each mode is a chunk of its own, so a fragment
 * only downloads the modes of the files it opens). Module objects, never destructured imports.
 */
export async function languageSupport(id: EditorLanguage["id"]): Promise<Extension> {
  switch (id) {
    case "markdown": {
      const m = await import("@codemirror/lang-markdown");
      return m.markdown({ base: m.markdownLanguage });
    }
    case "javascript": {
      const m = await import("@codemirror/lang-javascript");
      return m.javascript({ jsx: true });
    }
    case "typescript": {
      const m = await import("@codemirror/lang-javascript");
      return m.javascript({ typescript: true, jsx: true });
    }
    case "json": {
      const m = await import("@codemirror/lang-json");
      return m.json();
    }
    case "css": {
      const m = await import("@codemirror/lang-css");
      return m.css();
    }
    case "html":
    case "xml": {
      const m = await import("@codemirror/lang-html");
      return m.html();
    }
    default:
      return [];
  }
}

const v = (name: string) => `var(--sw-code-${name})`;

/** Token colours: CSS variables, so `.dark` switches them without rebuilding the editor. */
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword], color: v("keyword") },
  { tag: [t.string, t.special(t.string), t.regexp], color: v("string") },
  { tag: [t.number, t.bool, t.null, t.atom], color: v("number") },
  { tag: [t.comment, t.lineComment, t.blockComment], color: v("comment"), fontStyle: "italic" },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName)],
    color: v("function"),
  },
  { tag: [t.typeName, t.className, t.namespace], color: v("type") },
  { tag: [t.propertyName, t.attributeName], color: v("property") },
  { tag: [t.tagName, t.angleBracket], color: v("tag") },
  { tag: [t.heading, t.heading1, t.heading2, t.heading3], color: v("heading"), fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: v("link"), textDecoration: "underline" },
  { tag: [t.monospace], color: v("string") },
  { tag: [t.quote], color: v("comment") },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: v("meta") },
  { tag: t.invalid, color: "var(--destructive)" },
]);

/** The editor's chrome from the shadcn tokens: no hard-coded colour. */
const theme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--foreground)",
    backgroundColor: "var(--background)",
    fontSize: "13px",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily:
      'ui-monospace, "SFMono-Regular", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace',
    lineHeight: "1.6",
  },
  ".cm-content": { caretColor: "var(--foreground)", padding: "6px 0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)", borderLeftWidth: "2px" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    border: "none",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px", minWidth: "40px" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--foreground)" },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklab, var(--muted) 55%, transparent)",
    boxShadow:
      "inset 0 1px 0 color-mix(in oklab, var(--border) 70%, transparent), inset 0 -1px 0 color-mix(in oklab, var(--border) 70%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    { backgroundColor: "color-mix(in oklab, var(--primary) 22%, transparent) !important" },
  ".cm-selectionMatch": { backgroundColor: "color-mix(in oklab, var(--primary) 12%, transparent)" },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "color-mix(in oklab, var(--primary) 18%, transparent)",
    outline: "1px solid color-mix(in oklab, var(--primary) 45%, transparent)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in oklab, var(--sw-code-number) 25%, transparent)",
    outline: "1px solid color-mix(in oklab, var(--sw-code-number) 50%, transparent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklab, var(--primary) 30%, transparent)",
  },
  // Fold markers show while the pointer is over the gutter, as in VS Code.
  ".cm-foldGutter .cm-gutterElement": {
    padding: "0 4px",
    cursor: "pointer",
    color: "var(--muted-foreground)",
    opacity: "0",
    transition: "opacity 120ms",
  },
  ".cm-gutters:hover .cm-foldGutter .cm-gutterElement": { opacity: "1" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--muted)",
    border: "1px solid var(--border)",
    color: "var(--muted-foreground)",
  },
  ".cm-panels": {
    backgroundColor: "var(--muted)",
    color: "var(--foreground)",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel.cm-search": { padding: "6px 8px", fontFamily: "inherit", fontSize: "12px" },
  ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": {
    fontSize: "12px",
  },
  ".cm-textfield": {
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    border: "1px solid var(--input)",
    borderRadius: "4px",
    padding: "2px 6px",
  },
  ".cm-textfield:focus": { outline: "2px solid var(--ring)", outlineOffset: "-1px" },
  ".cm-button": {
    backgroundImage: "none",
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
    border: "1px solid var(--border)",
    borderRadius: "4px",
    padding: "2px 8px",
  },
  ".cm-button:active": { backgroundColor: "var(--accent)" },
  ".cm-panel button[name=close]": { color: "var(--muted-foreground)", cursor: "pointer" },
  ".cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
  },
});

/** What an editor tells its owner. */
export interface EditorCallbacks {
  /** The document changed (typed, pasted, undone). */
  onChange(text: string): void;
  /** The main selection moved: 1-based line and column. */
  onCursor(line: number, column: number): void;
  /** CodeMirror's own texts (its search panel's) in the interface language. */
  phrases?(): Record<string, string>;
}

/** The phrases of CodeMirror's search panel and go-to-line prompt, by the key bundles use. */
export const CODEMIRROR_PHRASES: Readonly<Record<string, string>> = {
  find: "Find",
  replace: "Replace",
  next: "next",
  previous: "previous",
  all: "all",
  "match-case": "match case",
  regexp: "regexp",
  "by-word": "by word",
  "replace-one": "replace",
  "replace-all": "replace all",
  close: "close",
  "current-match": "current match",
  "on-line": "on line",
  "go-to-line": "Go to line",
  go: "go",
};

/** CodeMirror's English phrase of each key (`replace-one` and `replace` differ only in case). */
const PHRASE_OF: Readonly<Record<string, string>> = {
  ...CODEMIRROR_PHRASES,
  "replace-one": "replace",
};

/** Translated phrases (by key) as CodeMirror's `phrases` facet takes them (by English text). */
export function phrasesOf(translated: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(translated).flatMap(([key, text]) => {
      const english = PHRASE_OF[key];
      return english === undefined ? [] : [[english, text]];
    }),
  );
}

const phraseCompartments = new WeakMap<EditorView, Compartment>();

/** Give an editor its phrases again (the interface language changed). */
export function setPhrases(view: EditorView, phrases: Record<string, string>): void {
  const compartment = phraseCompartments.get(view);
  if (compartment)
    view.dispatch({ effects: compartment.reconfigure(EditorState.phrases.of(phrases)) });
}

/** A CodeMirror view in `parent` holding `text`, in `language`'s mode. */
export function createEditor(
  parent: HTMLElement,
  text: string,
  language: EditorLanguage,
  callbacks: EditorCallbacks,
): EditorView {
  const listener = EditorView.updateListener.of((update) => {
    if (update.docChanged) callbacks.onChange(update.state.doc.toString());
    if (update.docChanged || update.selectionSet) {
      const head = update.state.selection.main.head;
      const line = update.state.doc.lineAt(head);
      callbacks.onCursor(line.number, head - line.from + 1);
    }
  });
  const mode = new Compartment();
  const phrases = new Compartment();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        foldGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap,
          ...foldKeymap,
          indentWithTab,
        ]),
        syntaxHighlighting(highlight),
        mode.of([]),
        phrases.of(EditorState.phrases.of(callbacks.phrases?.() ?? {})),
        language.id === "markdown" ? EditorView.lineWrapping : [],
        theme,
        listener,
      ],
    }),
  });
  phraseCompartments.set(view, phrases);
  void languageSupport(language.id).then(
    (support) => {
      // The editor may be gone by now (its tab closed while the mode loaded).
      if (view.dom.isConnected) view.dispatch({ effects: mode.reconfigure(support) });
    },
    () => undefined,
  );
  return view;
}

/** Replace the whole document (a reload), keeping the cursor where it can stay. */
export function replaceText(view: EditorView, text: string): void {
  const head = Math.min(view.state.selection.main.head, text.length);
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: head },
  });
}

/** Put the cursor at the start of 0-based `line`, scrolled to the top, and focus the editor. */
export function revealLine(view: EditorView, line: number): void {
  const target = view.state.doc.line(Math.min(Math.max(line + 1, 1), view.state.doc.lines));
  view.dispatch({
    selection: { anchor: target.from },
    effects: EditorView.scrollIntoView(target.from, { y: "start", yMargin: 16 }),
  });
  view.focus();
}
