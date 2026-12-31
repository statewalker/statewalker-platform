// The code of a block, edited in place with the code editor's colours, brackets, indentation and
// completions (./code-help.ts). The document has what is typed at once; Escape and Mod-Enter leave the
// field for its block, and the arrows go on to the blocks around it.

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { Annotation, Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { type Editor, useEditor } from "@portabletext/editor";
import {
  codeColours,
  type EditorLanguage,
  languageOf,
} from "@statewalker/system.files/code-editor";
import { codeHelp } from "@statewalker/system.files/code-help";
import { useContext, useEffect, useRef } from "react";
import { type Path, writeAtEnd } from "./blocks.js";
import { aroundCell, namesFor } from "./cells/around.js";
import { closing, completing } from "./code-help.js";
import { Page } from "./page-context.js";
import { DocumentUri, OWN_EVENTS } from "./static.js";

/** A change from the document: it has it already. */
const given = Annotation.define<boolean>();

/** The editor's language for what a block says of its own ("js cell", "yaml title=x"). */
export const codeLanguage = (language: string): EditorLanguage => {
  const name = language.trim().split(/\s/)[0]?.toLowerCase() ?? "";
  const ending = { javascript: "js", ojs: "js", typescript: "ts", markdown: "md" }[name] ?? name;
  return languageOf(`code.${ending}`);
};

/** The language the page's help is asked for; none for others, Observable's own JavaScript too. */
const helped = (language: string): "javascript" | "typescript" | undefined =>
  /^\s*(?:js|jsx|mjs|javascript)\b/i.test(language)
    ? "javascript"
    : /^\s*(?:ts|tsx|typescript)\b/i.test(language)
      ? "typescript"
      : undefined;

/** Puts the note's cursor on the block at `path`, or on the one before or after it. */
function goBeside(editor: Editor, path: Path, by: -1 | 0 | 1): boolean {
  const { value } = editor.getSnapshot().context;
  // inside a special block, its own neighbours are the editor's to find
  const from = value.findIndex((b) => b._key === (path[0] as { _key?: string })?._key);
  const block = value[from + by];
  if (!block) {
    if (by > 0) writeAtEnd(editor);
    return by > 0;
  }
  const children =
    block._type === "block" ? (block.children as { _key: string; text?: string }[]) : [];
  const child = by < 0 ? children.at(-1) : children[0];
  const point = {
    path: [{ _key: block._key }, ...(child ? ["children", { _key: child._key }] : [])],
    offset: by < 0 ? (child?.text?.length ?? 0) : 0,
  };
  editor.send({ type: "focus" });
  editor.send({ type: "select", at: { anchor: point, focus: point } as never });
  return true;
}

export function CodeField({
  value,
  language,
  label,
  path,
  id,
}: {
  /** The block's key. */
  id: string;
  value: string;
  language: string;
  label: string;
  path: unknown;
}) {
  const document = useEditor();
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | undefined>(undefined);
  const mode = useRef(new Compartment()).current;
  const help = useRef(new Compartment()).current;
  const uri = useContext(DocumentUri);
  const { run, front, paged } = useContext(Page);
  const now = useRef({ document, path, value, language, uri, run, front, paged, id });
  now.current = { document, path, value, language, uri, run, front, paged, id };
  useEffect(() => {
    const parent = box.current;
    if (!parent) return;
    const leave = (editor: EditorView) => {
      editor.contentDOM.blur();
      goBeside(now.current.document, now.current.path as Path, 0);
      return true;
    };
    /** Goes on to the block before or after from the text's first or last line. */
    const on = (by: -1 | 1) => (editor: EditorView) => {
      const { main } = editor.state.selection;
      if (!main.empty) return false;
      const { doc } = editor.state;
      const line = doc.lineAt(main.head);
      if (by < 0 ? line.number > 1 : line.number < doc.lines) return false;
      // a long line is drawn on several rows
      const next = editor.moveVertically(main, by > 0);
      if (next.head !== main.head && next.head !== (by < 0 ? 0 : doc.length)) return false;
      return goBeside(now.current.document, now.current.path as Path, by);
    };
    const around = () =>
      [
        now.current.document.getSnapshot().context.value,
        now.current.front?.(),
        now.current.id,
        now.current.paged,
      ] as const;
    const own = [completing(() => namesFor(...around()))];
    /** The page's help, while the field is worked in: a note may have many. */
    let helping: { dispose(): void } | undefined;
    const stop = () => {
      helping?.dispose();
      helping = undefined;
    };
    const start = (editor: EditorView) => {
      const { uri, run, language } = now.current;
      const kind = helped(language);
      const make = codeHelp();
      if (helping || !kind || !make || !uri || !run) return;
      const back = () => {
        if (helping !== made) return;
        stop();
        editor.dispatch({ effects: help.reconfigure(own) });
      };
      const made = make({
        uri,
        language: kind,
        around: () => aroundCell(...around()),
        run,
        // the language's own words again, where the page has no more to say
        failed: () => queueMicrotask(back),
      });
      helping = made;
      editor.dispatch({ effects: help.reconfigure([closing, made.extensions]) });
    };
    const editor = new EditorView({
      parent,
      state: EditorState.create({
        doc: now.current.value,
        extensions: [
          Prec.high(
            keymap.of([
              { key: "Escape", run: leave },
              { key: "Mod-Enter", run: leave },
            ]),
          ),
          help.of(own),
          keymap.of([
            { key: "ArrowUp", run: on(-1) },
            { key: "ArrowDown", run: on(1) },
          ]),
          EditorView.domEventHandlers({
            focus: (_event, editor) => {
              // not while the editor is told of the focus
              queueMicrotask(() => view.current === editor && start(editor));
            },
            blur: (_event, editor) => {
              queueMicrotask(() => {
                if (view.current !== editor || editor.hasFocus || !helping) return;
                stop();
                editor.dispatch({ effects: help.reconfigure(own) });
              });
            },
          }),
          history(),
          indentOnInput(),
          bracketMatching(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          mode.of([]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "false" }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (update.transactions.some((tr) => tr.annotation(given))) return;
            now.current.document.send({
              type: "block.set",
              at: now.current.path as never,
              props: { code: update.state.doc.toString() },
            });
          }),
        ],
      }),
    });
    view.current = editor;
    // The document's editor listens above this field, and would take its keys, its clipboard and
    // its input for the document's. Mod-S is the document's: it saves what is typed here too.
    const keep = (event: Event) => {
      const save =
        event instanceof KeyboardEvent &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "s";
      if (!save) event.stopPropagation();
    };
    for (const type of OWN_EVENTS) parent.addEventListener(type, keep);
    return () => {
      for (const type of OWN_EVENTS) parent.removeEventListener(type, keep);
      view.current = undefined;
      stop();
      editor.destroy();
    };
  }, [label, mode, help]);
  const { id: colours } = codeLanguage(language);
  useEffect(() => {
    let live = true;
    void codeColours(colours).then((extensions) => {
      if (live) view.current?.dispatch({ effects: mode.reconfigure(extensions) });
    });
    return () => {
      live = false;
    };
  }, [colours, mode]);
  useEffect(() => {
    const editor = view.current;
    const had = editor?.state.doc.toString();
    // what is typed here comes back later: a field being typed in is ahead of the document
    if (!editor || had === value || editor.hasFocus) return;
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: value },
      annotations: given.of(true),
    });
  }, [value]);
  return <div ref={box} className="sw-pt-pre sw-pt-source sw-pt-code-field" />;
}
