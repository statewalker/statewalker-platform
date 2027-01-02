// The page's half of the vector image editor: the drawing of an SVG file (editor.ts), its text
// shared with whoever else has the file open.

import { type ClientRenderer, draftText } from "@statewalker/core.sdk/client";
import { DRAWING_EDITOR, type DrawingEditorProps } from "../src/api.js";
import { LABELS, type Label } from "../src/labels.js";
import { DrawingEditor } from "./editor.js";

const textsOf = (labels: string | undefined): Partial<Record<Label, string>> => {
  try {
    return JSON.parse(labels || "{}");
  } catch {
    return {};
  }
};

export function activate(renderer: ClientRenderer): void {
  renderer.define(
    DRAWING_EDITOR,
    (props: DrawingEditorProps, context) => {
      const texts = textsOf(props.labels);
      const editor = new DrawingEditor({
        context,
        t: (key) => texts[key] ?? LABELS[key],
        reading: !!context.reading || props.locked === "yes",
        onChange: (text) => draft.local(text),
        onSave: () => draft.sent(() => context.action("save")),
      });
      const draft = draftText(context, "text", props.text ?? "", (text) => editor.setText(text));
      editor.setText(draft.text);
      const unkeep = context.state?.keep("zoom", () => editor.zoom);
      return {
        element: editor.element,
        update(next) {
          draft.remote(String(next.text ?? ""));
        },
        dispose() {
          unkeep?.();
          editor.dispose();
          draft.flush();
          draft.dispose();
        },
      };
    },
    ["text", "uri", "locked", "labels"],
  );
}
