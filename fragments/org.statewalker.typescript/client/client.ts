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
import { type Diagnostic as CodeMirrorDiagnostic, linter, lintGutter } from "@codemirror/lint";
import type { Extension } from "@codemirror/state";
import { EditorView, hoverTooltip, keymap, type Tooltip } from "@codemirror/view";
import { type ClientRenderer, draftText } from "@statewalker/core.sdk/client";
import { OpenResource } from "@statewalker/system.files/api";
import {
  baselineOf,
  createCodeEditor,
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
  type QuickInfo,
  QuickInfoAt,
  TYPESCRIPT_EDITOR,
  type TypeScriptEditorProps,
} from "../src/api.js";

/** Runs a command of the runtime (the page's `context.run`). */
export type Run = (command: string, args?: unknown) => Promise<unknown>;

/** Opens a file: in the editor's own tab, whose Back returns to it, where the page has tabs. */
type Open = (uri: string) => Promise<unknown>;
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
  } else await quietly(() => open(String(target.uri)), undefined);
  return target;
}

/** The language service's extensions for the editor of `uri`. */
export function languageService(run: Run, uri: string, open?: Open): Extension[] {
  return [
    autocompletion({ override: [completionSource(run, uri)] }),
    linter(lintSource(run, uri), { delay: 600 }),
    lintGutter(),
    hoverTooltip(hoverSource(run, uri), { hoverTime: 400 }),
    keymap.of([
      {
        key: "F12",
        run: (view) => {
          void goToDefinition(run, uri, view, view.state.selection.main.head, open);
          return true;
        },
      },
    ]),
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
    ({ text, uri, base: first }: TypeScriptEditorProps, context) => {
      let base = first;
      const element = document.createElement("div");
      element.className = "typescript-editor sw-fill min-h-64 overflow-hidden rounded-md border";
      const draft = draftText(context, "text", text ?? "", (t) => editor.setText(t));
      const run: Run = (command, args) => context.run(command, args);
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
          extensions: languageService(run, uri, context.open),
          outline: (o) => context.outline?.(o),
          places: (go) => context.places?.(go),
          state: context.state,
          tools: (tools) => context.tools?.(tools),
          more: [
            {
              id: "definition",
              label: ["tools.definition", "Go to Definition"],
              icon: "corner-down-right",
              group: "find",
              menu: "edit",
              menuOnly: true,
              key: "F12",
              run: () => {
                const { view } = editor;
                void goToDefinition(run, uri, view, view.state.selection.main.head, context.open);
              },
            },
          ],
        },
      );
      return {
        element,
        update: (props) => {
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
    ["text", "uri", "base"],
  );
}
