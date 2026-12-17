// The notes fragment's client half (statewalker/statewalker-root#831, N11; apps/notes' `surfaces`
// demo): a component of its own, NoteEditor (CodeMirror, from system.files/code-editor), which the
// notes view places to write a note, and what the notes view's tab says.

import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { runOn, useModel } from "@statewalker/core.workbench.view-shadcn";
import {
  type CodeEditor,
  createCodeEditor,
  languageOf,
} from "@statewalker/system.files/code-editor";
import { Button } from "@statewalker/ui.view.shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState } from "react";
import { NOTES_VIEW } from "../src/api.js";

/** A note being written, in Markdown: its button (or Mod-S) runs the view's `add` with the text,
 * then it empties. Its labels are the view's (`/labels`), in the interface language. */
export function NoteEditor({ client, surfaceId }: ComponentProps) {
  const labels = (useModel(client, surfaceId).labels ?? {}) as Record<string, string>;
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditor | undefined>(undefined);
  const [text, setText] = useState("");
  const add = () => {
    const value = editor.current?.view.state.doc.toString() ?? "";
    if (!value.trim()) return;
    runOn(client, surfaceId, "add", { text: value });
    editor.current?.view.dispatch({
      changes: { from: 0, to: editor.current.view.state.doc.length, insert: "" },
    });
  };
  const addRef = useRef(add);
  addRef.current = add;
  useEffect(() => {
    if (!parent.current) return;
    const created = createCodeEditor(parent.current, "", languageOf("note.md"), {
      onChange: setText,
      onSave: () => addRef.current(),
    });
    editor.current = created;
    return () => {
      created.dispose();
      editor.current = undefined;
    };
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={parent}
        className="min-h-20 overflow-hidden rounded-md border"
        role="group"
        aria-label={labels.placeholder ?? "Write a note"}
      />
      <Button size="sm" className="self-start" disabled={!text.trim()} onClick={add}>
        {labels.add ?? "Add"}
      </Button>
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("NoteEditor", NoteEditor);
  // the tab says the view's own title, already in the interface language
  renderer.surface?.({
    match: NOTES_VIEW,
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Notes"),
    icon: "notebook-pen",
    zone: "main",
  });
}
