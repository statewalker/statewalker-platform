// The library for the fragments that read a type of file (`MarkdownAdapter`): the entry `./content`.
// The runtime half imports only what it uses of it, ./text.js: the Markdown conversion comes with
// the fragments that need it.

export { isCode } from "./code.js";
export {
  decodeText,
  documentOf,
  MAX_CONTENT,
  MAX_TITLE,
  NotEdited,
  neverText,
  notEdited,
  readBytes,
  type SectionSource,
  sectionKeys,
  Unreadable,
  unreadableReason,
} from "./document.js";
export { blocksToMarkdown, markdownDocument } from "./markdown.js";
export { textDocument } from "./text.js";
