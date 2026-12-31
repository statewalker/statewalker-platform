// The Portable Text fragment's public contract: the page component its editor surface sends.

export const ID = "org.statewalker.portable-text";
/** Its setting: links from the top of the project. */
export const LINKS_FROM_TOP = "links-from-top";
/** Its setting: whether a note's cells run as it opens, or only once the reader says so. */
export const RUN_CELLS = "run-cells";

/** The page component (client.tsx): a rich-text (WYSIWYG) editor of a Markdown file on
 * @portabletext/editor. `text` is the Markdown, bound to the view object's draft field. */
export const RICH_TEXT_EDITOR = "RichTextEditor";

export interface RichTextEditorProps {
  text: string;
  uri: string;
  placeholder: string;
  /** Not empty when links are written from the top of the project, not relative to the note. */
  fromTop?: string;
  /** "ask" when the note's cells run only once the reader says so. */
  cells?: string;
  /** The editor that shows the same file as Markdown, where there is one. */
  source?: string;
}
