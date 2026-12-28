// The files fragment's client half: `CodeEditor`, the text editor on CodeMirror
// (./code-editor.ts, also the package's `./code-editor` entry), the language from the file's name. Its text is the view object's draft field,
// shared by every connection: what is typed is written there, another connection's typing is
// applied as the smallest change, Mod-S runs `save`.
// Source: statewalker-platform apps/files fragments/text-editor (CodeMirror, one tab per file).

import { type ClientRenderer, draftText } from "@statewalker/core.sdk/client";
import { CODE_EDITOR, type CodeEditorProps, OpenResource } from "./api.js";
import { createCodeEditor, labelOf, languageOf } from "./code-editor.js";

export function activate(renderer: ClientRenderer): void {
  renderer.opensFiles?.(OpenResource.id);
  renderer.define(
    CODE_EDITOR,
    ({ text, uri }: CodeEditorProps, context) => {
      const element = document.createElement("div");
      element.className = "code-editor sw-fill min-h-64 overflow-hidden rounded-md border";
      const draft = draftText(context, "text", text ?? "", (t) => editor.setText(t));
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
          outline: (o) => context.outline?.(o),
          state: context.state,
          tools: (tools) => context.tools?.(tools),
          places: (go) => context.places?.(go),
        },
      );
      return {
        element,
        update: (props) => draft.remote(props.text ?? ""),
        dispose: () => {
          draft.flush();
          draft.dispose();
          editor.dispose();
        },
      };
    },
    ["text", "uri"],
  );
}
