// The live cells of a Markdown text (```` ```js cell ````): what a view that shows the text needs to
// have them run. One client half of the page knows how (org.statewalker.portable-text's, in frames
// apart from the page) and says so here; another's preview asks for it, and shows the code where
// there is none.

/** Whether a code block's language marks a live cell: a sample of code in a document never runs. */
export const isCell = (language: string | undefined): boolean =>
  /^\s*(js|javascript|ts|typescript|ojs|html)\s+cell(\s+echo)?\s*$/i.test(language ?? "");

/** The cells of one text, drawn. */
export interface DrawnCells {
  /** The text as it is now, and an element for each of its cells, in its order: those outside of
   * lists and quotes. An element given again keeps what it shows. */
  show(markdown: string, places: readonly HTMLElement[]): void;
  dispose(): void;
}
/** Draws cells. */
export type DrawCells = (options: {
  /** They run only once the reader says so. */
  ask: boolean;
  /** An empty element in the page beside the text, looking as it does: where they run. */
  host: HTMLElement;
}) => DrawnCells;

let known: DrawCells | undefined;

/** Says how this page runs cells. */
export const provideCells = (draw: DrawCells): void => {
  known = draw;
};
/** How this page runs cells; undefined where nothing does. */
export const cellsDrawer = (): DrawCells | undefined => known;
