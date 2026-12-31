// The diagrams of a Markdown text (```mermaid): what a view that shows the text needs to have them
// drawn. One client half of the page knows how (org.statewalker.markdown's) and says so here; another's
// editor asks for it, and shows the code where there is none.

/** Whether a code block's language names a diagram. */
export const isDiagram = (language: string | undefined): boolean =>
  /^mermaid$/i.test(language?.trim() ?? "");

/** Draws each of `places` (an element with `data-diagram=""` and the diagram's text in a `code`) in
 * place of its code. One that can't be drawn keeps its code, with the reason under it. */
export type DrawDiagrams = (places: readonly HTMLElement[]) => Promise<void>;

let known: DrawDiagrams | undefined;

/** Says how this page draws diagrams. */
export const provideDiagrams = (draw: DrawDiagrams): void => {
  known = draw;
};
/** How this page draws them; undefined where nothing does. */
export const diagramsDrawer = (): DrawDiagrams | undefined => known;
