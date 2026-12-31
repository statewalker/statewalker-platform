// The live cells of a Markdown text (```` ```js cell ````): what a view that shows the text needs to
// have them run. One client half of the page knows how (org.statewalker.portable-text's, in frames
// apart from the page) and says so here; another's preview asks for it, and shows the code where
// there is none.

/** What a code block's language says of a live cell. */
export interface CellSaid {
  /** What its code is written in: "js", "ts", "ojs" or "html". */
  mode: string;
  /** Its code stays in view (it is pinned). */
  echo: boolean;
  /** It runs for the other cells: nothing it gives is shown. */
  hidden: boolean;
}

const CELL = /^\s*(js|javascript|ts|typescript|ojs|html)\s+cell((?:\s+(?:echo|hidden))*)\s*$/i;
const MODES: Record<string, string> = { javascript: "js", typescript: "ts" };

/** What `language` says when it marks a live cell (`js cell`, `ts cell echo`, `js cell hidden`):
 * nothing for any other code, for a sample of code in a document never runs. */
export function cellOf(language: string | undefined): CellSaid | undefined {
  const [, name, said = ""] = CELL.exec(language ?? "") ?? [];
  if (!name) return undefined;
  const mode = name.toLowerCase();
  return { mode: MODES[mode] ?? mode, echo: /echo/i.test(said), hidden: /hidden/i.test(said) };
}

/** Whether a code block's language marks a live cell. */
export const isCell = (language: string | undefined): boolean => !!cellOf(language);

/** `language` with its cell pinned or not, hidden or not. */
export function saidCell(language: string, now: Partial<Pick<CellSaid, "echo" | "hidden">>) {
  const was = cellOf(language);
  if (!was) return language;
  const { echo, hidden } = { ...was, ...now };
  const name = language.trim().split(/\s+/)[0];
  return [name, "cell", ...(echo ? ["echo"] : []), ...(hidden ? ["hidden"] : [])].join(" ");
}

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
