// The Portable Text fragment's public contract: the page component its editor surface sends.

export const PORTABLE_TEXT = "org.example.portable-text";

/** The page component (client.tsx): a rich-text (WYSIWYG) editor of a Markdown file on
 * @portabletext/editor. `text` is the Markdown, bound to the view object's draft field. */
export const RICH_TEXT_EDITOR = "RichTextEditor";

export interface RichTextEditorProps {
  text: string;
  uri: string;
  placeholder: string;
}
