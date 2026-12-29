// The code of a block, edited in place with the code editor's colours, brackets and indentation.
// The document has what is typed at once; Escape and Mod-Enter leave the field.

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { Annotation, Compartment, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { useEditor } from "@portabletext/editor";
import {
  codeColours,
  type EditorLanguage,
  languageOf,
} from "@statewalker/system.files/code-editor";
import { useEffect, useRef } from "react";
import { OWN_EVENTS } from "./static.js";

/** A change from the document: it has it already. */
const given = Annotation.define<boolean>();

/** The editor's language for what a block says of its own ("js cell", "yaml title=x"). */
export const codeLanguage = (language: string): EditorLanguage => {
  const name = language.trim().split(/\s/)[0]?.toLowerCase() ?? "";
  const ending = { javascript: "js", ojs: "js", typescript: "ts", markdown: "md" }[name] ?? name;
  return languageOf(`code.${ending}`);
};

export function CodeField({
  value,
  language,
  label,
  path,
}: {
  value: string;
  language: string;
  label: string;
  path: unknown;
}) {
  const document = useEditor();
  const box = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | undefined>(undefined);
  const mode = useRef(new Compartment()).current;
  const now = useRef({ document, path, value });
  now.current = { document, path, value };
  useEffect(() => {
    const parent = box.current;
    if (!parent) return;
    const leave = (editor: EditorView) => {
      editor.contentDOM.blur();
      return true;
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
    const own = (event: Event) => {
      const save =
        event instanceof KeyboardEvent &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "s";
      if (!save) event.stopPropagation();
    };
    for (const type of OWN_EVENTS) parent.addEventListener(type, own);
    return () => {
      for (const type of OWN_EVENTS) parent.removeEventListener(type, own);
      view.current = undefined;
      editor.destroy();
    };
  }, [label, mode]);
  const { id } = codeLanguage(language);
  useEffect(() => {
    let live = true;
    void codeColours(id).then((colours) => {
      if (live) view.current?.dispatch({ effects: mode.reconfigure(colours) });
    });
    return () => {
      live = false;
    };
  }, [id, mode]);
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
