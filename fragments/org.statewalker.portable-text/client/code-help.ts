// Completions in a block's code: from the page's help for JavaScript and TypeScript where it has one
// (the TypeScript fragment's language server), which knows what the note's other cells define; else
// the language's own words, the code's own names and the names the note gives a cell.

import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import { EditorState, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import type { GivenName } from "./cells/around.js";

/** Completes with `names`: those of a value after its name and a dot (`tables.`), else the others. */
export const givenNames =
  (names: () => readonly GivenName[]) =>
  (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[\w$]*$/);
    if (!word) return null;
    const line = context.state.doc.lineAt(context.pos);
    const of = /([\w$]+)\s*\.\s*$/.exec(line.text.slice(0, word.from - line.from))?.[1];
    const after = /\.\s*$/.test(line.text.slice(0, word.from - line.from));
    if (word.from === word.to && !context.explicit && !after) return null;
    const options = names().filter((name) => (after ? !!of && name.of === of : !name.of));
    if (!options.length) return null;
    return {
      from: word.from,
      options: options.map(({ label, type }) =>
        // a table named by several words has no place after a dot
        after && !/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(label)
          ? {
              label,
              type,
              apply(view, _completion, from, to) {
                const dot = view.state.sliceDoc(0, from).lastIndexOf(".");
                const insert = `[${JSON.stringify(label)}]`;
                view.dispatch({
                  changes: { from: dot, to, insert },
                  selection: { anchor: dot + insert.length },
                });
              },
            }
          : { label, type, boost: 1 },
      ),
      validFor: /^[\w$]*$/,
    };
  };

/** Brackets and quotes closed as they open. */
export const closing: Extension = [closeBrackets(), keymap.of(closeBracketsKeymap)];

/** What every block's code has: that, and completions as one types. */
export const completing = (names: () => readonly GivenName[]): Extension => {
  // the same ones each time: an answer is known by the source that was asked
  const data = [{ autocomplete: givenNames(names) }];
  return [closing, autocompletion(), EditorState.languageData.of(() => data)];
};
