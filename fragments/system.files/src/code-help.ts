// Help with code that stands inside another file, a block of a Markdown text: completions, the type
// under the pointer, problems. The client half that knows a language says so here; an editor of
// such code asks for it, and has the language's own words where there is none.

import type { Extension } from "@codemirror/state";

export interface CodeHelpOptions {
  /** The file the code stands in. */
  uri: string;
  language: "javascript" | "typescript";
  /** The code that runs with this one, as it is now: what it may use, before it and after it. None of
   * it is shown, nor its problems. */
  around(): { before: string; after: string };
  /** Runs a command of the runtime (the page's `context.run`). */
  run(command: string, args?: unknown): Promise<unknown>;
  /** Called when there is no answer to be had here: the editor goes on with its own. */
  failed?(): void;
}

/** The help of one editor. */
export interface CodeHelp {
  extensions: Extension[];
  /** After the editor is gone, or left. */
  dispose(): void;
}
export type MakeCodeHelp = (options: CodeHelpOptions) => CodeHelp;

let known: MakeCodeHelp | undefined;

/** Says how this page helps with JavaScript and TypeScript. */
export const provideCodeHelp = (make: MakeCodeHelp): void => {
  known = make;
};
/** How this page helps with them; undefined where nothing does. */
export const codeHelp = (): MakeCodeHelp | undefined => known;
