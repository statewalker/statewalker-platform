// The TypeScript fragment's client half: `TypeScriptEditor`, the files fragment's CodeMirror editor
// (@statewalker/system.files/code-editor) with TypeScript as its language server
// (@statewalker/system.files/language-server): completions as one types, problems underlined, the type
// under the pointer, help with a call's parameters, definitions, references, a new name, formatting.
// The server is the fragment's `lsp` command, run with the editor's unsaved text, so it answers as
// the page's user sees the project; a new name is `RenameSymbol`, which writes the other files. Its
// text is the view object's draft field, shared by every connection; Mod-S runs `save`.

import type { EditorView } from "@codemirror/view";
import { type ClientRenderer, draftText } from "@statewalker/core.sdk/client";
import { openPicker } from "@statewalker/core.shell.browser";
import { OpenResource } from "@statewalker/system.files/api";
import { breakpointGutter, toggleBreakpointAt } from "@statewalker/system.files/breakpoint-gutter";
import {
  baselineOf,
  createCodeEditor,
  labelOf,
  languageOf,
} from "@statewalker/system.files/code-editor";
import { type CodeHelpOptions, provideCodeHelp } from "@statewalker/system.files/code-help";
import {
  commandTransport,
  languageServer,
  type ServerPlace,
} from "@statewalker/system.files/language-server";
import {
  LanguageServerRequest,
  RenameSymbol,
  type TextEdit,
  TYPESCRIPT_EDITOR,
  type TypeScriptEditorProps,
} from "../src/api.js";
import { CAPABILITIES } from "../src/lsp.js";

/** Runs a command of the runtime (the page's `context.run`). */
export type Run = (command: string, args?: unknown) => Promise<unknown>;

/** The fragment's service as a language server. */
export const typeScriptServer = (run: Run) =>
  commandTransport(CAPABILITIES, async (request) => {
    const { result } = (await run(LanguageServerRequest.id, request)) as { result?: unknown };
    return result;
  });

type Position = { line: number; character: number };

/** An answer with every line counted from `lines` further up, without what stands outside of the
 * `count` lines from there: the code around the one that was asked about. */
function above(answer: unknown, lines: number, count: number): unknown {
  if (Array.isArray(answer))
    return answer
      .filter((item) => {
        const line = (item as { range?: { start: Position } } | null)?.range?.start.line;
        return line === undefined || (line >= lines && line < lines + count);
      })
      .map((item) => above(item, lines, count));
  if (!answer || typeof answer !== "object") return answer;
  const { line, character } = answer as Partial<Position>;
  if (typeof line === "number" && typeof character === "number")
    return { line: Math.max(0, line - lines), character };
  return Object.fromEntries(
    Object.entries(answer).map(([name, value]) => [name, above(value, lines, count)]),
  );
}

/** The fragment's service for code inside another file, between the code that runs with it. */
export const typeScriptHelp = ({ uri, language, around, run, failed }: CodeHelpOptions) => {
  const { completionProvider, hoverProvider, signatureHelpProvider, diagnosticProvider } =
    CAPABILITIES;
  const transport = commandTransport(
    { completionProvider, hoverProvider, signatureHelpProvider, diagnosticProvider },
    async ({ text, method, params }) => {
      const { before, after } = around();
      const lines = before.split("\n").length;
      const asked = params as { position?: Position };
      const { position } = asked;
      const { result } = (await run(LanguageServerRequest.id, {
        uri,
        language,
        method,
        // a line of its own, which ends what stands before it
        text: `${before}\n${text}\n;${after}`,
        params: position
          ? { ...asked, position: { ...position, line: position.line + lines } }
          : asked,
      }).catch((e: unknown) => {
        failed?.();
        throw e;
      })) as { result?: unknown };
      return above(result, lines, text.split("\n").length);
    },
  );
  const { extensions, dispose } = languageServer({ uri, languageId: language, transport });
  return { extensions, dispose };
};

/** Lists the places that name a symbol, to go to one. */
const listReferences = (places: ServerPlace[]) =>
  openPicker({
    title: ["tools.references", "Find References"],
    placeholder: ["tools.references", "Find References"],
    items: () =>
      places.map(({ uri, line, text, go }, i) => ({
        id: `${uri}:${line}:${i}`,
        label: text ?? labelOf(uri),
        detail: `${pathOf(uri)}:${line}`,
        icon: "file-code",
        choose: go,
      })),
  });

/** The files whose change may change what is wrong in another. */
const SOURCES = /\.([cm]?[jt]sx?|json)$/;

/** A file's path in its mount. */
const pathOf = (uri: string) => decodeURIComponent(uri.replace(/^\w+:\/\/[^/]*\//, ""));

export function activate(renderer: ClientRenderer): void {
  provideCodeHelp(typeScriptHelp);
  renderer.define(
    TYPESCRIPT_EDITOR,
    (props: TypeScriptEditorProps, context) => {
      let latest: Partial<TypeScriptEditorProps> = props;
      const { text, uri } = props;
      let { base } = props;
      const element = document.createElement("div");
      element.className = "typescript-editor sw-fill min-h-64 overflow-hidden";
      const draft = draftText(context, "text", text ?? "", (t) => editor.setText(t));
      const run: Run = (command, args) => context.run(command, args);
      const { open = (uri: string) => run(OpenResource.id, { uri }) } = context;
      const language = languageOf(uri);
      const transport = typeScriptServer(run);
      // what is wrong here may be mended, or made, in another file
      const unwatch = context.watch?.(`${/^\w+:\/\/[^/]*/.exec(uri)?.[0]}/`, (changed) => {
        if (changed !== uri && SOURCES.test(changed)) transport.recheck(uri);
      });
      const server = languageServer({
        uri,
        languageId: language.id,
        transport,
        // a file that does not open stays where it is
        open: (at, place) => void Promise.resolve(open(at, place)).catch(() => undefined),
        references: listReferences,
        rename: async (ask) => {
          const { edits = [] } = (await run(RenameSymbol.id, { uri, ...ask })) as {
            edits?: TextEdit[];
          };
          return edits;
        },
        newName: () => latest.newName,
        renameLabel: () => latest.rename,
      });
      const editor = createCodeEditor(
        element,
        text ?? "",
        language,
        {
          onChange: (t) => draft.local(t),
          onSave: () => {
            draft.sent(() => context.action("save"));
          },
        },
        {
          label: labelOf(uri),
          readOnly: context.reading,
          baseline: baselineOf(context, uri),
          extensions: [breakpointGutter(uri), ...server.extensions],
          outline: (o) => context.outline?.(o),
          places: (go) => context.places?.(go),
          state: context.state,
          tools: (tools) => context.tools?.(tools),
          acts: [
            ...server.acts,
            {
              id: "breakpoint",
              label: ["tools.breakpoint", "Toggle Breakpoint"] as const,
              group: "debug",
              menu: "run",
              key: "F9",
              run: (view: EditorView) => toggleBreakpointAt(view, uri),
            },
          ].map((act) => ({ ...act, menuOnly: true })),
          status: server.status,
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
          unwatch?.();
          draft.flush();
          draft.dispose();
          editor.dispose();
          server.dispose();
        },
      };
    },
    ["text", "uri", "base", "newName", "rename"],
  );
}
