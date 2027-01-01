// PROTOTYPE: CodeMirror 6 for the fragments' client halves (the files fragment's CodeEditor, the
// markdown fragment's MarkdownEditor): line numbers, the active line, history, search, bracket
// matching, folding, a syntax mode per language (each a chunk of its own, loaded on first use),
// and a theme from the shadcn tokens (light and dark follow `.dark` through the CSS variables
// the page's stylesheet defines). Bundled once: the page's build shares it between client halves.
//
// COPIED from statewalker-platform packages-react/file-editor.view.react/src/{codemirror,
// languages}.ts (createEditor, the theme, the highlight style, languageSupport, languageOf).
// Changed: no phrases (CodeMirror's search panel stays English), a Save key (Mod-s), and
// `setText`, which applies a text from elsewhere (another connection's typing) as the smallest
// change, so the cursor stays where it was.

import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldAll,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  LanguageDescription,
  type LanguageSupport,
  syntaxHighlighting,
  unfoldAll,
} from "@codemirror/language";
import {
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import {
  Annotation,
  Compartment,
  EditorState,
  type Extension,
  Transaction,
} from "@codemirror/state";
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
import { nameOf } from "@statewalker/core.sdk";
import {
  type DocumentOutline,
  type EditorTool,
  type GoToPlace,
  type InstanceState,
  type SelectionPlace,
  textEdits,
} from "@statewalker/core.sdk/client";
import { askAgain, type Baseline, changeBars } from "./change-bars.js";
import { changesState, cursorFor, keepState, startState } from "./editor-state.js";
import { outlineExtension } from "./outline.js";
import { tabWalk } from "./tab-walk.js";

/** A language the editor knows: its id (picks the CodeMirror mode) and the name the status bar shows. */
export interface EditorLanguage {
  readonly id:
    | "plaintext"
    | "markdown"
    | "javascript"
    | "typescript"
    | "json"
    | "css"
    | "html"
    | "xml"
    | "sql";
  readonly name: string;
}

const LANGUAGES: Record<EditorLanguage["id"], string> = {
  plaintext: "Plain Text",
  markdown: "Markdown",
  javascript: "JavaScript",
  typescript: "TypeScript",
  json: "JSON",
  css: "CSS",
  html: "HTML",
  xml: "XML",
  sql: "SQL",
};

const BY_EXTENSION: Record<string, EditorLanguage["id"]> = {
  md: "markdown",
  markdown: "markdown",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  json: "json",
  jsonc: "json",
  css: "css",
  html: "html",
  htm: "html",
  svg: "xml",
  xml: "xml",
  sql: "sql",
};

const BY_MIME: Record<string, EditorLanguage["id"]> = {
  "text/markdown": "markdown",
  "text/javascript": "javascript",
  "application/javascript": "javascript",
  "text/typescript": "typescript",
  "application/typescript": "typescript",
  "application/json": "json",
  "text/css": "css",
  "text/html": "html",
  "image/svg+xml": "xml",
  "application/xml": "xml",
  "text/xml": "xml",
  "application/sql": "sql",
};

/** The last path segment of a `file:///…` URI (or a path), decoded. */
function basename(uri: string): string {
  const path = uri.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const name = path.slice(path.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The language of `uri`: its extension wins, then `mimeType`, then plain text. */
export function languageOf(uri: string, mimeType?: string): EditorLanguage {
  const name = basename(uri);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const mime = mimeType?.split(";")[0]?.trim().toLowerCase();
  const id = BY_EXTENSION[extension] ?? (mime ? BY_MIME[mime] : undefined) ?? "plaintext";
  return { id, name: LANGUAGES[id] };
}

/** The languages a Markdown text's code blocks are coloured in, by the first word after the fence
 * (a live cell's too: "js cell"). */
const IN_MARKDOWN = (
  [
    ["javascript", ["js", "jsx", "mjs", "ojs"]],
    ["typescript", ["ts", "tsx"]],
    ["json", ["jsonc"]],
    ["css", []],
    ["html", ["htm"]],
    ["xml", ["svg"]],
    ["sql", []],
  ] as const
).map(([name, alias]) =>
  LanguageDescription.of({
    name,
    alias,
    load: () => languageSupport(name) as Promise<LanguageSupport>,
  }),
);

/**
 * The syntax mode of a language, loaded on demand (each mode is a chunk of its own, so a fragment
 * only downloads the modes of the files it opens). Module objects, never destructured imports.
 */
async function languageSupport(id: EditorLanguage["id"]): Promise<Extension> {
  switch (id) {
    case "markdown": {
      const m = await import("@codemirror/lang-markdown");
      return m.markdown({ base: m.markdownLanguage, codeLanguages: IN_MARKDOWN });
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
    case "sql": {
      const m = await import("@codemirror/lang-sql");
      return m.sql({ dialect: m.PostgreSQL });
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

/** A change that came from elsewhere: not reported back as typing. */
const remote = Annotation.define<boolean>();

export interface CodeEditor {
  readonly view: EditorView;
  /** The text from elsewhere: applied as the smallest changes, not reported to `onChange`, and
   * not taken back by this editor's Undo. */
  setText(text: string): void;
  /** The file's base version may have moved: it is asked for again. */
  rebase(): void;
  dispose(): void;
}

/** A tool that acts on an editor. */
export type EditorAct = Omit<EditorTool, "run"> & { run(view: EditorView): void };

/** The keys of a tool ("Ctrl+Shift+F") as CodeMirror names them ("Mod-Shift-f"). */
const keyName = (key: string) =>
  key
    .split("+")
    .map((k) => (k === "Ctrl" ? "Mod" : k.length === 1 ? k.toLowerCase() : k))
    .join("-");

/** The languages whose brackets and quotes close as they open: the code. */
const PAIRED = new Set<EditorLanguage["id"]>([
  "javascript",
  "typescript",
  "json",
  "css",
  "html",
  "xml",
  "sql",
]);

/** Room before the line numbers for the handle of the paragraph's tools. */
const HANDLE = 22;
const roomForHandle = EditorView.theme({
  ".cm-lineNumbers .cm-gutterElement": { paddingInlineStart: `${HANDLE}px` },
});

/** The lines around the cursor up to an empty one, with their numbers. */
function placeOf(view: EditorView): SelectionPlace {
  return {
    kind: "text",
    within: view.scrollDOM,
    rect() {
      const { doc, selection } = view.state;
      let first = doc.lineAt(selection.main.from);
      let last = doc.lineAt(selection.main.to);
      if (first.text.trim())
        while (first.number > 1 && doc.line(first.number - 1).text.trim())
          first = doc.line(first.number - 1);
      if (last.text.trim())
        while (last.number < doc.lines && doc.line(last.number + 1).text.trim())
          last = doc.line(last.number + 1);
      const { left, width } = view.scrollDOM.getBoundingClientRect();
      const top = view.documentTop + view.lineBlockAt(first.from).top;
      const bottom = view.documentTop + view.lineBlockAt(last.to).bottom;
      return new DOMRect(left + HANDLE, top, width - HANDLE, bottom - top);
    },
    focus: () => view.focus(),
  };
}

/** How long the status bar waits for the cursor to rest, in ms. */
const REST = 120;

/** What an editing fragment adds to the editor: its own CodeMirror extensions (a language
 * service's completions, problems and hover), after the editor's own. */
export interface CodeEditorOptions {
  /** What is edited, told to a screen reader (`labelOf` a file's URI). */
  label?: string;
  /** Nobody types in it (the page's `context.reading`): it has no Save, nor what changes the text. */
  readOnly?: boolean | undefined;
  extensions?: readonly Extension[];
  /** The file's base version (`baselineOf`): the lines that differ from it are marked. */
  baseline?: Baseline;
  /** Hears the text's outline, read from its syntax (./outline.ts), as it is typed and as the
   * cursor moves: what an editor passes to its page's `context.outline`. */
  outline?(outline: DocumentOutline): void;
  /** Hears the editor's tools (Save, Undo, Redo, Find, folds), as what can be undone changes: what an
   * editor passes to its page's `context.tools`. `more` are the fragment's own, after them. */
  tools?(tools: readonly EditorTool[]): void;
  more?: readonly EditorTool[];
  /** Hears where the paragraph with the cursor is, as both change: what an editor of a text made of
   * paragraphs passes to its page's `context.selection`, for the tools `atSelection`. */
  selection?(place: SelectionPlace): void;
  /** What the fragment's editor does to its text, by a menu and by keys, typing or not. */
  acts?: readonly EditorAct[];
  /** What the fragment says of the text in the page's status bar, beside the cursor's line and the
   * language: read again as the editor changes. */
  status?(view: EditorView): readonly EditorTool[];
  /** Hears how to go to a line of the text: what an editor passes to its page's
   * `context.places`. */
  places?(go: GoToPlace): void;
  /** Where the editor keeps its cursor, its folds and what can be undone, and starts from: its
   * page's `context.state`. */
  state?: InstanceState | undefined;
}

/** A CodeMirror editor in `parent` holding `text`, in `language`'s mode. */
/** An editor's label: the name of the file it shows. */
export const labelOf = nameOf;
export { baselineOf } from "./change-bars.js";

export function createCodeEditor(
  parent: HTMLElement,
  text: string,
  language: EditorLanguage,
  callbacks: { onChange(text: string): void; onSave?(): void; onCursor?(line: number): void },
  options: CodeEditorOptions = {},
): CodeEditor {
  /** The cursor kept waits for the text. */
  let pending = false;
  const listener = EditorView.updateListener.of((update) => {
    if (update.docChanged && !update.transactions.some((tr) => tr.annotation(remote))) {
      // typed in: the file is empty, no text of its own is on its way
      pending = false;
      callbacks.onChange(update.state.doc.toString());
    }
    if (update.docChanged) tellTools();
    if (options.tools && !resting)
      resting = setTimeout(() => {
        resting = undefined;
        tellTools(true);
      }, REST);
    if (update.docChanged || update.selectionSet || update.geometryChanged) tellPlace(update.view);
    if (changesState(update)) options.state?.changed();
    if (update.selectionSet && callbacks.onCursor)
      callbacks.onCursor(update.state.doc.lineAt(update.state.selection.main.head).number);
  });
  const tellPlace = (view: EditorView) => {
    if (!options.readOnly) options.selection?.(placeOf(view));
  };
  /** Where the cursor is and what the text is written in, for the page's status bar. */
  const statusOf = ({ state }: EditorView): EditorTool[] => {
    const { head } = state.selection.main;
    const { number, from } = state.doc.lineAt(head);
    const at = { line: number, column: head - from + 1 };
    const item = { group: "status", menu: "statusbar", menuOnly: true };
    return [
      ...(options.status?.(view) ?? []),
      {
        ...item,
        id: "position",
        label: ["tools.position", "Ln {line}, Col {column}", at],
        run: () => void gotoLine(view),
      },
      { ...item, id: "language", label: language.name, run: () => view.focus() },
    ];
  };
  let resting: ReturnType<typeof setTimeout> | undefined;
  // told once, then only as Undo or Redo starts or stops having something to do, or the status moves
  let told = { tools: "", status: "" };
  const tellTools = (rested = false) => {
    if (!options.tools) return;
    const [undoes, redoes] = [undoDepth(view.state) > 0, redoDepth(view.state) > 0];
    const status = statusOf(view);
    const now = `${undoes} ${redoes}`;
    const said = JSON.stringify(status.map((s) => [s.label, s.icon]));
    // the status waits for the cursor to rest
    if (told.tools === now && (!rested || told.status === said)) return;
    told = { tools: now, status: said };
    const act = (command: (view: EditorView) => boolean) => () => {
      command(view);
      // these open a panel of the editor's, which takes the focus
      if (command !== openSearchPanel && command !== gotoLine) view.focus();
    };
    const changing: EditorTool[] = [
      ...(callbacks.onSave
        ? [
            {
              id: "save",
              label: ["tools.save", "Save"] as const,
              icon: "save",
              group: "save",
              menu: "file",
              key: "Ctrl+S",
              run: () => callbacks.onSave?.(),
            },
          ]
        : []),
      {
        id: "undo",
        label: ["tools.undo", "Undo"],
        icon: "undo-2",
        group: "undo",
        menu: "edit",
        key: "Ctrl+Z",
        enabled: undoes,
        run: act(undo),
      },
      {
        id: "redo",
        label: ["tools.redo", "Redo"],
        icon: "redo-2",
        group: "undo",
        menu: "edit",
        key: "Ctrl+Shift+Z",
        enabled: redoes,
        run: act(redo),
      },
    ];
    options.tools([
      ...(options.readOnly ? [] : changing),
      {
        id: "find",
        label: ["tools.find", "Find…"],
        icon: "search",
        group: "find",
        menu: "edit",
        key: "Ctrl+F",
        run: act(openSearchPanel),
      },
      {
        id: "go-to-line",
        label: ["tools.go-to-line", "Go to Line…"],
        group: "find",
        menu: "edit",
        menuOnly: true,
        run: act(gotoLine),
      },
      {
        id: "fold-all",
        label: ["tools.fold-all", "Fold All"],
        group: "folds",
        menu: "view",
        menuOnly: true,
        run: act(foldAll),
      },
      {
        id: "unfold-all",
        label: ["tools.unfold-all", "Unfold All"],
        group: "folds",
        menu: "view",
        menuOnly: true,
        run: act(unfoldAll),
      },
      ...(options.readOnly ? [] : (options.more ?? [])),
      ...(options.acts ?? []).map((tool) => ({ ...tool, run: () => tool.run(view) })),
      ...status,
    ]);
  };
  const mode = new Compartment();
  const start = startState(
    text,
    [
      lineNumbers(),
      highlightActiveLineGutter(),
      foldGutter(),
      options.baseline ? changeBars(options.baseline) : [],
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      EditorState.readOnly.of(!!options.readOnly),
      indentOnInput(),
      bracketMatching(),
      PAIRED.has(language.id) ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : [],
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      keymap.of([
        {
          key: "Mod-s",
          preventDefault: true,
          run: () => {
            if (!options.readOnly) callbacks.onSave?.();
            return true;
          },
        },
        ...(options.acts ?? []).flatMap(({ key, run }) =>
          key
            ? [
                {
                  key: keyName(key),
                  preventDefault: true,
                  run: (view: EditorView) => {
                    run(view);
                    return true;
                  },
                },
              ]
            : [],
        ),
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        ...foldKeymap,
        indentWithTab,
      ]),
      tabWalk,
      syntaxHighlighting(highlight),
      mode.of([]),
      language.id === "markdown" ? EditorView.lineWrapping : [],
      theme,
      options.selection && !options.readOnly ? roomForHandle : [],
      EditorView.contentAttributes.of({ "aria-label": options.label ?? "Text" }),
      listener,
      ...(options.extensions ?? []),
      options.outline ? outlineExtension(language.id, options.outline) : [],
    ],
    options.state,
  );
  const view = new EditorView({ parent, state: start.state });
  if (start.effects.length) view.dispatch({ effects: start.effects });
  pending = start.pending;
  const unkeep = options.state && keepState(view, options.state);
  tellTools();
  tellPlace(view);
  // the line asked for before its text came
  let wanted: number | undefined;
  const goTo = (startLine: number) => {
    const { doc } = view.state;
    wanted = doc.length ? undefined : startLine;
    const at = doc.line(Math.min(startLine, doc.lines)).from;
    view.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 24 }),
    });
    view.focus();
  };
  options.places?.(({ startLine }) => startLine && goTo(startLine));
  let gone = false;
  void languageSupport(language.id).then(
    (support) => {
      // the editor may be gone by now (its tab closed while the mode loaded); one in a tab behind
      // another is out of the document, but still there
      if (!gone) view.dispatch({ effects: mode.reconfigure(support) });
    },
    () => undefined,
  );
  return {
    view,
    setText(text) {
      const now = view.state.doc.toString();
      // The editor's own line ends: a slice of a text with others could start or end between a
      // `\r` and its `\n`, which the editor would read as one more line.
      const next = text.replace(/\r\n?/g, "\n");
      if (next === now) return;
      // each place apart, so the cursor stays between two of them; never undone here: it is
      // someone else's (#915)
      view.dispatch({
        changes: textEdits(now, next),
        annotations: [
          remote.of(true),
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
      const back = pending && options.state ? cursorFor(view.state, options.state) : undefined;
      pending = false;
      if (back) view.dispatch(back);
      if (wanted) goTo(wanted);
    },
    rebase: () => view.dispatch({ effects: askAgain.of(null) }),
    dispose() {
      gone = true;
      clearTimeout(resting);
      unkeep?.();
      view.destroy();
    },
  };
}

/** The colours alone, for code edited in a place that has its own look (a block of a document). */
export const codeColours = async (id: EditorLanguage["id"]): Promise<Extension[]> => [
  syntaxHighlighting(highlight),
  await languageSupport(id).catch(() => []),
];

/** What a view that only shows code needs to look as the editor does: `language`'s mode, its
 * colours and the theme (a comparison's two sides). */
export async function codeAppearance(language: EditorLanguage): Promise<Extension[]> {
  return [
    lineNumbers(),
    highlightSpecialChars(),
    drawSelection(),
    syntaxHighlighting(highlight),
    theme,
    await languageSupport(language.id).catch(() => []),
  ];
}
