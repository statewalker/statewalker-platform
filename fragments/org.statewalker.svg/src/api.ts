// The vector image fragment's public contract: the page component its editor sends.

export const ID = "org.statewalker.svg";

/** The page component (client/client.ts): an editor of a drawing, an SVG file. */
export const DRAWING_EDITOR = "DrawingEditor";

export interface DrawingEditorProps {
  /** The file's text, bound to the view object's draft field. */
  text: string;
  uri: string;
  /** "yes" when the file's storage takes no changes. */
  locked?: string;
  /** The editor's texts in the reader's language, as JSON, by their key (labels.ts). */
  labels?: string;
}
