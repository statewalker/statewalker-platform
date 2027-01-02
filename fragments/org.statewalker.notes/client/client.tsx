// The notes fragment's client half (statewalker/statewalker-root#831, N11; apps/notes' `surfaces`
// demo): a component of its own, NoteEditor (CodeMirror, from system.files/code-editor), which the
// notes view places to write a note. The view's tab is its view type's (title and icon).

import type { ClientContext, ClientRenderer, EditorTool } from "@statewalker/core.sdk/client";
import {
  askOn,
  runOn,
  useDocument,
  useInstanceState,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import { Button } from "@statewalker/core.ui.view-shadcn";
import { formatting, formattingKeys } from "@statewalker/fragment.markdown/formatting";
import {
  type CodeEditor,
  createCodeEditor,
  languageOf,
} from "@statewalker/system.files/code-editor";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LINKS_OF, LINKS_PANEL, MAP_PANEL, type Note, TAGS_PANEL } from "../src/api.js";
import { LinksOfNote, NoteLinks } from "./links.js";
import { NoteMap } from "./map.js";
import { usePage } from "./panel.js";
import { NoteTags } from "./tags.js";

interface Model {
  labels?: Record<string, string>;
  notes?: Pick<Note, "id" | "text">[];
  /** What other fragments do with the notes. */
  actions?: { key: string; title: string }[];
}

/** A note's name: its first line with words, without its marks. */
const nameOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/^[\s#>*+-]+/, "").trim())
    .find(Boolean) ?? "…";

/** A note being written, in Markdown: its button (or Mod-S) runs the view's `add` with the text,
 * then it empties. Its labels are the view's (`/labels`), in the interface language. It tells the
 * page of its view too: the tools of the note, what other fragments do with the notes, and the
 * notes themselves as its outline. */
export function NoteEditor({ client, surfaceId }: ComponentProps) {
  const { labels = {}, notes, actions } = useModel(client, surfaceId) as Model;
  const [tools, setTools] = useState<readonly EditorTool[]>([]);
  const parent = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditor | undefined>(undefined);
  const state = useInstanceState(surfaceId);
  const [text, setText] = useViewState(surfaceId, "text", "");
  const started = useRef(text);
  const label = labels.placeholder ?? "Write a note";
  const add = () => {
    const value = editor.current?.view.state.doc.toString() ?? "";
    if (!value.trim()) return;
    void Promise.resolve(askOn(client, surfaceId, "add", { text: value })).then((answer) => {
      const view = editor.current?.view;
      // refused, it stays; what was typed since does too
      if (!answer?.accepted || view?.state.doc.toString() !== value) return;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: "" } });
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
      {
        state,
        label,
        extensions: [formattingKeys],
        tools: setTools,
        more: formatting(() => created.view),
      },
    );
    editor.current = created;
    return () => {
      created.dispose();
      editor.current = undefined;
    };
  }, [state, setText, label]);
  const { add: addLabel = "Add", addNote = "Add Note" } = labels;
  const written = !!text.trim();
  const others = JSON.stringify(actions ?? []);
  const all = useMemo<EditorTool[]>(
    () => [
      ...tools.map((tool) =>
        tool.id === "save" ? { ...tool, label: addNote, icon: "plus", enabled: written } : tool,
      ),
      ...(JSON.parse(others) as { key: string; title: string }[]).map(({ key, title }) => ({
        id: `action-${key}`,
        label: title,
        group: "change",
        menu: "edit",
        menuOnly: true,
        run: () => runOn(client, surfaceId, "action", { key }),
      })),
    ],
    [tools, addNote, written, others, client, surfaceId],
  );
  const listed = JSON.stringify((notes ?? []).map((n) => [n.id, nameOf(n.text)]));
  const outline = useMemo(() => {
    const entries = (JSON.parse(listed) as [string, string][]).map(([id, name]) => ({
      id,
      label: name,
    }));
    return {
      entries,
      go(id: string) {
        // the view's list is drawn by the page from its data: a note's text is the only body in its
        // row, and the rows are in the notes' order
        const texts = parent.current
          ?.closest("[data-surface]")
          ?.querySelectorAll('[data-variant="body"]');
        texts?.[entries.findIndex((e) => e.id === id)]?.scrollIntoView({ block: "start" });
      },
    };
  }, [listed]);
  useDocument(surfaceId, { tools: all, outline });
  return (
    <div className="flex flex-col gap-2">
      <div
        ref={parent}
        className="min-h-20 overflow-hidden rounded-md border"
        role="group"
        // before the editor, which would make a new line
        onKeyDownCapture={(e) => {
          if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
          e.preventDefault();
          e.stopPropagation();
          add();
        }}
        aria-label={label}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!written} onClick={add}>
          {addLabel}
        </Button>
        {labels.keys && written ? (
          <span className="text-xs text-muted-foreground">{labels.keys}</span>
        ) : null}
      </div>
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
