// What a note's page and the frames of its cells say to each other. The frames share an origin that
// is never the page's: the page only sends them messages, and believes a message only from the
// frame it made, on that origin.

/** One cell of a note. */
export interface Cell {
  id: string;
  /** "js", "ts", "ojs" or "html". */
  mode: string;
  code: string;
}

/** How the note looks, so that a result looks a part of it. */
export interface Theme {
  color: string;
  font: string;
  size: string;
  scheme: string;
}

/** The page to the frame that runs the cells: all the note has for them. */
export interface NoteMessage {
  type: "note";
  cells: readonly Cell[];
  /** The note's tables by the heading above each, and its properties. */
  values: Readonly<Record<string, unknown>>;
  theme: Theme;
}

/** A frame to the page: it listens, what it shows is so high, or the reader pressed on what it shows,
 * and not on something in it that answers a press itself. */
export type FrameMessage =
  | { type: "ready" }
  | { type: "height"; height: number }
  | { type: "pressed" };

/** What the running frame offers the ones that show a result: its global `cells`. */
export interface Running {
  /** Puts the cell's result in `body`, now and after each change. */
  show(id: string, body: HTMLElement): void;
}

/** What a frame's address says after `#`: the page's origin, the running frame's name, the cell. */
export const addressed = (hash: string) => {
  const said = new URLSearchParams(hash.replace(/^#/, ""));
  return {
    page: said.get("page") ?? "",
    run: said.get("run") ?? "",
    cell: said.get("cell") ?? "",
  };
};

/** The note's page, around the wall this frame stands in (./page.tsx). */
export const notePage = (): Window => window.parent.parent;
