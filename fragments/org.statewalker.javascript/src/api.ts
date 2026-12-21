// The JavaScript fragment's public contract: types and tokens only. Views of a TypeScript or
// JavaScript resource (statewalker-root#705), each made from the syntax tree.

import { declare, type Rendition, viewToken } from "@statewalker/core.kernel";

export const ID = "org.statewalker.javascript";
const { view } = declare(ID);

/** A syntax tree node as JSON: a token when it has no children; `from`/`to` index the text. */
export interface SyntaxNode {
  type: string;
  from: number;
  to: number;
  children?: SyntaxNode[];
}

/** resource+ast://… : the file's syntax tree (Lezer's JavaScript grammar, TypeScript dialect). */
export const AstView = viewToken<Rendition & { body: SyntaxNode }>("ast");
/** resource+org.statewalker.javascript.javascript://… : the file with its types removed. */
export const JavaScriptView = view<Rendition & { body: string }>("javascript");
/** resource+org.statewalker.javascript.minified://… : the JavaScript without comments and spaces. */
export const MinifiedView = view<Rendition & { body: string }>("minified");
/** resource+org.statewalker.javascript.markdown://… : what the file declares and exports, then its source. */
export const MarkdownView = view<Rendition & { body: string }>("markdown");
