// The notes fragment's client half (statewalker/statewalker-root#831, N11; apps/notes' `surfaces`
// demo): a component of its own, NoteEditor (CodeMirror, from system.files/code-editor), which the
// notes view places to write a note. The view's tab is its view type's (title and icon).

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useInstanceState, useModel, useViewState } from "@statewalker/core.shell.browser";
import { Button } from "@statewalker/core.ui.view-shadcn";
import {
  type CodeEditor,
  createCodeEditor,
  languageOf,
} from "@statewalker/system.files/code-editor";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef } from "react";
import { LINKS_OF, LINKS_PANEL, MAP_PANEL, TAGS_PANEL } from "../src/api.js";
import { LinksOfNote, NoteLinks } from "./links.js";
import { NoteMap } from "./map.js";
import { usePage } from "./panel.js";
import { NoteTags } from "./tags.js";

/** A note being written, in Markdown: its button (or Mod-S) runs the view's `add` with the text,
 * then it empties. Its labels are the view's (`/labels`), in the interface language. */
export function NoteEditor({ client, surfaceId }: ComponentProps) {
  const labels = (useModel(client, surfaceId).labels ?? {}) as Record<string, string>;
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditor | undefined>(undefined);
  const state = useInstanceState(surfaceId);
  const [text, setText] = useViewState(surfaceId, "text", "");
  const started = useRef(text);
  const label = labels.placeholder ?? "Write a note";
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
    const created = createCodeEditor(
      parent.current,
      started.current,
      languageOf("note.md"),
      { onChange: setText, onSave: () => addRef.current() },
      { state, label },
    );
    editor.current = created;
    return () => {
      created.dispose();
      editor.current = undefined;
    };
  }, [state, setText, label]);
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={parent}
        className="min-h-20 overflow-hidden rounded-md border"
        role="group"
        aria-label={label}
      />
      <Button size="sm" className="self-start" disabled={!text.trim()} onClick={add}>
        {labels.add ?? "Add"}
      </Button>
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("NoteEditor", NoteEditor);
  renderer.component?.(LINKS_PANEL, NoteLinks);
  renderer.component?.(LINKS_OF, LinksOfNote);
  renderer.component?.(TAGS_PANEL, NoteTags);
  renderer.component?.(MAP_PANEL, NoteMap);
}

export function start(context: ClientContext): void {
  usePage(context);
}
