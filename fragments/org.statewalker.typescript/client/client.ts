// The TypeScript fragment's client half: `TypeScriptEditor`, the files fragment's CodeMirror editor
// (@statewalker/system.files/code-editor) with TypeScript's language service: completions as one
// types, problems underlined and in the gutter, the type and documentation of what the pointer is
// over, and F12 (or Mod-click) going to a definition, in this file or by opening another. Each is
// a command of the runtime (this fragment's), run with the editor's unsaved text, so it answers
// as the page's user sees the project. Its text is the view object's draft field, shared by every
// connection; Mod-S runs `save`.

import {
  autocompletion,
  type Completion as CodeMirrorCompletion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import {
  type Diagnostic as CodeMirrorDiagnostic,
  diagnosticCount,
  forEachDiagnostic,
  linter,
  nextDiagnostic,
  previousDiagnostic,
} from "@codemirror/lint";
import type { Extension } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, showDialog, type Tooltip } from "@codemirror/view";
import {
  type ClientRenderer,
  type DocumentPlace,
  draftText,
  type EditorTool,
} from "@statewalker/core.sdk/client";
import { openPicker } from "@statewalker/core.shell.browser";
import { OpenResource } from "@statewalker/system.files/api";
import { breakpointGutter, toggleBreakpointAt } from "@statewalker/system.files/breakpoint-gutter";
import {
  baselineOf,
  createCodeEditor,
  type EditorAct,
  labelOf,
  languageOf,
} from "@statewalker/system.files/code-editor";
import {
  type Completion,
  Completions,
  type Definition,
  DefinitionAt,
  type Diagnostic,
  Diagnostics,
  FormatText,
  type QuickInfo,
  QuickInfoAt,
  type Reference,
  ReferencesAt,
  RenameSymbol,
  type TextEdit,
  TYPESCRIPT_EDITOR,
  type TypeScriptEditorProps,
} from "../src/api.js";

/** Runs a command of the runtime (the page's `context.run`). */
export type Run = (command: string, args?: unknown) => Promise<unknown>;

/** Opens a file at a place of it: in the editor's own tab, whose Back returns to it, where the page
 * has tabs. */
type Open = (uri: string, options?: { place?: DocumentPlace }) => Promise<unknown>;
const openBy =
  (run: Run): Open =>
  (uri) =>
    run(OpenResource.id, { uri });

/** CodeMirror's icon of a TypeScript kind. */
const TYPES: Record<string, string> = {
  function: "function",
  "local function": "function",
  method: "method",
  property: "property",
  getter: "property",
  setter: "property",
  class: "class",
  interface: "interface",
  type: "type",
  enum: "enum",
  "enum member": "enum",
  module: "namespace",
  keyword: "keyword",
  const: "constant",
  var: "variable",
  let: "variable",
  "local var": "variable",
  parameter: "variable",
  alias: "variable",
};

const quietly = async <T>(work: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await work();
  } catch {
    return fallback;
  }
};

/** Completions at the cursor, from the runtime: after a dot, or once a word is being typed. */
export const completionSource =
  (run: Run, uri: string) =>
  async (context: CompletionContext): Promise<CompletionResult | null> => {
    const word = context.matchBefore(/[\w$]*/);
    const before = context.state.sliceDoc(Math.max(0, context.pos - 1), context.pos);
    if (!context.explicit && word?.from === word?.to && before !== ".") return null;
    const text = context.state.doc.toString();
    const found = await quietly(
      () =>
        run(Completions.id, { uri, text, offset: context.pos }) as Promise<{
          from: number;
          entries: Completion[];
        }>,
      undefined,
    );
    if (!found?.entries.length) return null;
    return {
      from: found.from,
      options: found.entries.map(
        (e): CodeMirrorCompletion => ({
          label: e.name,
          type: TYPES[e.kind] ?? "text",
          detail: e.kind,
          ...(e.insert ? { apply: e.insert } : {}),
        }),
      ),
      validFor: /^[\w$]*$/,
    };
  };

/** The file's problems, from the runtime, for the editor's text as it is. */
export const lintSource =
  (run: Run, uri: string) =>
  async (view: EditorView): Promise<CodeMirrorDiagnostic[]> => {
    const text = view.state.doc.toString();
    const found = await quietly(
      () => run(Diagnostics.id, { uri, text }) as Promise<{ diagnostics: Diagnostic[] }>,
      { diagnostics: [] },
    );
    // the text may have moved on while the answer came: keep every range inside it
    const end = view.state.doc.length;
    return found.diagnostics.map((d) => ({
      from: Math.min(d.from, end),
      to: Math.min(Math.max(d.to, d.from), end),
      severity: d.severity,
      message: d.message,
      source: `ts(${d.code})`,
    }));
  };

/** What the pointer is over: its type and documentation, from the runtime. */
export const hoverSource =
  (run: Run, uri: string) =>
  async (view: EditorView, pos: number): Promise<Tooltip | null> => {
    const text = view.state.doc.toString();
    const found = await quietly(
      () => run(QuickInfoAt.id, { uri, text, offset: pos }) as Promise<{ info?: QuickInfo }>,
      {},
    );
    const info = found.info;
    if (!info) return null;
    return {
      pos: info.from,
      end: info.to,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "sw-ts-hover max-w-md p-2 text-xs";
        const code = document.createElement("pre");
        code.className = "font-mono whitespace-pre-wrap";
        code.textContent = info.text;
        dom.append(code);
        if (info.documentation) {
          const doc = document.createElement("p");
          doc.className = "mt-1 text-muted-foreground whitespace-pre-wrap";
          doc.textContent = info.documentation;
          dom.append(doc);
        }
        return { dom };
      },
    };
  };

/** Goes to the definition of what is at `pos`: in this file, the cursor moves there; in
 * another of the project, that file opens (`open`). A library's declaration goes nowhere. */
export async function goToDefinition(
  run: Run,
  uri: string,
  view: EditorView,
  pos: number,
  open: Open = openBy(run),
): Promise<Definition | undefined> {
  const text = view.state.doc.toString();
  const found = await quietly(
    () =>
      run(DefinitionAt.id, { uri, text, offset: pos }) as Promise<{ definitions: Definition[] }>,
    { definitions: [] },
  );
  const target = found.definitions.find((d) => d.uri);
  if (!target?.uri) return undefined;
  if (target.uri === uri) {
    const at = Math.min(target.offset, view.state.doc.length);
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
    view.focus();
  } else
    await quietly(() => open(String(target.uri), { place: { startLine: target.line } }), undefined);
  return target;
}

/** What the runtime said no with, in the interface language. */
const refusal = (e: unknown) => String((e as Error)?.message ?? e);

/** Says `text` over the editor's text until it is closed. */
const say = (view: EditorView, text: string) =>
  void showDialog(view, {
    content: () => Object.assign(document.createElement("p"), { textContent: text }),
  });

/** Lists the places that name what is at the cursor, to go to one; one alone, or none, is said. */
export async function findReferences(
  run: Run,
  uri: string,
  view: EditorView,
  open: Open = openBy(run),
): Promise<Reference[]> {
  const text = view.state.doc.toString();
  const offset = view.state.selection.main.head;
  const { references } = await quietly(
    () => run(ReferencesAt.id, { uri, text, offset }) as Promise<{ references: Reference[] }>,
    { references: [] },
  );
  openPicker({
    title: ["tools.references", "Find References"],
    placeholder: ["tools.references", "Find References"],
    items: () =>
      references.map((r) => ({
        id: `${r.uri}:${r.offset}`,
        label: r.text,
        detail: `${r.path}:${r.line}`,
        icon: "file-code",
        choose: () => {
          if (r.uri === uri) goTo(view, r.offset);
          else void quietly(() => open(String(r.uri), { place: { startLine: r.line } }), undefined);
        },
      })),
  });
  return references;
}

const goTo = (view: EditorView, offset: number) => {
  view.dispatch({
    selection: { anchor: Math.min(offset, view.state.doc.length) },
    effects: EditorView.scrollIntoView(offset, { y: "center" }),
  });
  view.focus();
};

/** Makes `edits` in the editor as one change, which Undo takes back; none if its text has moved on
 * from `text`. */
function make(view: EditorView, text: string, edits: readonly TextEdit[]): boolean {
  if (view.state.doc.toString() !== text) return false;
  if (edits.length)
    view.dispatch({
      changes: edits.map(({ from, to, text: insert }) => ({ from, to, insert })),
      userEvent: "input.edit",
    });
  return true;
}

/** Renames what is at the cursor, everywhere in the project: asked over the text, with the name it
 * has. The other files are written; this one is changed in the editor. */
export function renameSymbol(run: Run, uri: string, view: EditorView, label: string): void {
  const { state } = view;
  const word = state.wordAt(state.selection.main.head);
  if (!word) return;
  const offset = word.from;
  const { result } = showDialog(view, {
    label,
    input: { value: state.sliceDoc(word.from, word.to), name: "name", required: "" },
    focus: true,
    submitLabel: "OK",
  });
  void result.then(async (form) => {
    view.focus();
    const name = (form?.elements.namedItem("name") as HTMLInputElement | null)?.value.trim();
    if (!name || name === state.sliceDoc(word.from, word.to)) return;
    const text = view.state.doc.toString();
    try {
      const { edits = [] } = (await run(RenameSymbol.id, { uri, text, offset, name })) as {
        edits?: TextEdit[];
      };
      make(view, text, edits);
    } catch (e) {
      say(view, refusal(e));
    }
  });
}

/** Lays the text out. */
export async function formatDocument(run: Run, uri: string, view: EditorView): Promise<void> {
  const text = view.state.doc.toString();
  const { edits } = await quietly(
    () => run(FormatText.id, { uri, text }) as Promise<{ edits: TextEdit[] }>,
    { edits: [] },
  );
  make(view, text, edits);
}

/** The language service's extensions for the editor of `uri`. */
export function languageService(run: Run, uri: string, open?: Open): Extension[] {
  return [
    autocompletion({ override: [completionSource(run, uri)] }),
    linter(lintSource(run, uri), { delay: 600 }),
    hoverTooltip(hoverSource(run, uri), { hoverTime: 400 }),
    keymap.of([{ key: "Shift-F8", run: previousDiagnostic }]),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!(event.metaKey || event.ctrlKey)) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return false;
        event.preventDefault();
        void goToDefinition(run, uri, view, pos, open);
        return true;
      },
    }),
  ];
}

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    TYPESCRIPT_EDITOR,
    (props: TypeScriptEditorProps, context) => {
      let latest: Partial<TypeScriptEditorProps> = props;
      const { text, uri } = props;
      let { base } = props;
      const element = document.createElement("div");
      element.className = "typescript-editor sw-fill min-h-64 overflow-hidden rounded-md border";
      const draft = draftText(context, "text", text ?? "", (t) => editor.setText(t));
      const run: Run = (command, args) => context.run(command, args);
      const { open } = context;
      const cursor = (view: EditorView) => view.state.selection.main.head;
      /** What the editor does, in its menus and by its keys. */
      const acts: EditorAct[] = [
        {
          id: "definition",
          label: ["tools.definition", "Go to Definition"],
          icon: "corner-down-right",
          group: "find",
          menu: "edit",
          key: "F12",
          run: (view) => void goToDefinition(run, uri, view, cursor(view), open),
        },
        {
          id: "references",
          label: ["tools.references", "Find References"],
          group: "find",
          menu: "edit",
          key: "Shift+F12",
          run: (view) => void findReferences(run, uri, view, open),
        },
        {
          id: "next-problem",
          label: ["tools.next-problem", "Next Problem"],
          group: "find",
          menu: "edit",
          key: "F8",
          run: (view) => void nextDiagnostic(view),
        },
        {
          id: "rename",
          label: ["tools.rename", "Rename Symbol…"],
          group: "change",
          menu: "edit",
          key: "F2",
          run: (view) => renameSymbol(run, uri, view, latest.newName || "New name"),
        },
        {
          id: "format",
          label: ["tools.format", "Format Document"],
          group: "change",
          menu: "edit",
          key: "Shift+Alt+F",
          run: (view) => void formatDocument(run, uri, view),
        },
        {
          id: "breakpoint",
          label: ["tools.breakpoint", "Toggle Breakpoint"],
          group: "debug",
          menu: "run",
          key: "F9",
          run: (view) => toggleBreakpointAt(view, uri),
        },
      ];
      /** The file's problems, counted in the status bar: a click goes to the next one. */
      const counted = (view: EditorView): EditorTool[] => {
        let errors = 0;
        forEachDiagnostic(view.state, (d) => {
          if (d.severity === "error") errors++;
        });
        const all = diagnosticCount(view.state);
        if (!all) return [];
        return [
          {
            id: "problems",
            label: String(errors || all),
            icon: errors ? "circle-x" : "alert",
            menu: "statusbar",
            menuOnly: true,
            run: () => void nextDiagnostic(view),
          },
        ];
      };
      const editor = createCodeEditor(
        element,
        text ?? "",
        languageOf(uri),
        {
          onChange: (t) => draft.local(t),
          onSave: () => {
            draft.flush();
            context.action("save");
          },
        },
        {
          label: labelOf(uri),
          baseline: baselineOf(context, uri),
          extensions: [breakpointGutter(uri), ...languageService(run, uri, open)],
          outline: (o) => context.outline?.(o),
          places: (go) => context.places?.(go),
          state: context.state,
          tools: (tools) => context.tools?.(tools),
          acts: acts.map((act) => ({ ...act, menuOnly: true })),
          status: counted,
        },
      );
      return {
        element,
        update: (props) => {
          latest = { ...latest, ...props };
          draft.remote(props.text ?? "");
          if (props.base !== base) editor.rebase();
          base = props.base;
        },
        dispose: () => {
          draft.flush();
          draft.dispose();
          editor.dispose();
        },
      };
    },
    ["text", "uri", "base", "newName"],
  );
}
