// The files fragment's client half: `CodeEditor`, the text editor on CodeMirror (@statewalker/core.code-editor.browser
// code-editor.ts), the language from the file's name. Its text is the view object's draft field,
// shared by every connection: what is typed is written there, another connection's typing is
// applied as the smallest change, Mod-S runs `save`.
// Source: statewalker-platform apps/files fragments/text-editor (CodeMirror, one tab per file).

import { type ClientRenderer, draftText } from "@statewalker/core.a2ui";
import { createCodeEditor, languageOf } from "@statewalker/core.code-editor.browser";
import { CODE_EDITOR, type CodeEditorProps } from "./api.ts";

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    CODE_EDITOR,
    ({ text, uri }: CodeEditorProps, context) => {
      const element = document.createElement("div");
      element.className =
        "code-editor h-[calc(100dvh-12rem)] min-h-64 overflow-hidden rounded-md border";
      const draft = draftText(context, "text", text ?? "", (t) => editor.setText(t));
      const editor = createCodeEditor(element, text ?? "", languageOf(uri), {
        onChange: (t) => draft.local(t),
        onSave: () => {
          draft.flush();
          context.action("save");
        },
      });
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
