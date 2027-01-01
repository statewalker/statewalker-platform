// The frame a note's cells run in (src/assets/cells.html): Observable's notebook runtime over the
// note's tables and properties, all cells of the note in one, so that they use each other's values.
// Each result is drawn in an element that stands in the frame of its cell (./show.ts), of this same
// origin. Observable's libraries come with it: there is no network here.

import * as Inputs from "@observablehq/inputs";
import { transpile } from "@observablehq/notebook-kit";
import { library, NotebookRuntime } from "@observablehq/notebook-kit/runtime";
import * as Plot from "@observablehq/plot";
import * as d3 from "d3";
import * as htl from "htl";
import {
  addressed,
  type Cell,
  type NoteMessage,
  notePage,
  type Running,
  type Theme,
} from "./protocol.js";
import { styles } from "./styles.js";

/** A variable of the runtime, as far as it is used here. */
interface Variable {
  define(name: string, inputs: string[], value: () => unknown): void;
  delete(): void;
  _observer: object;
}

interface Drawn {
  cell: Cell;
  root: HTMLElement;
  variables: Variable[];
}

export class Cells implements Running {
  #runtime = new NotebookRuntime({
    ...library,
    d3: () => d3,
    Plot: () => Plot,
    Inputs: () => Inputs,
    htl: () => htl,
    html: () => htl.html,
    svg: () => htl.svg,
  } as never);
  #drawn = new Map<string, Drawn>();
  #values = new Map<string, { variable: Variable; json: string }>();
  #bodies = new Map<string, HTMLElement>();
  #theme: Theme | undefined;
  #count = 0;

  constructor() {
    this.#give("tables", {});
    this.#give("properties", {});
  }

  /** Takes the note as it is now: what is the same keeps its value, and its state. */
  note({ cells, values, theme }: Pick<NoteMessage, "cells" | "values" | "theme">) {
    this.#theme = theme;
    for (const body of this.#bodies.values()) this.#dress(body);
    for (const [name, value] of Object.entries(values)) this.#give(name, value);
    const now = new Set(cells.map((cell) => cell.id));
    for (const [id, drawn] of this.#drawn)
      if (!now.has(id)) {
        this.#stop(drawn);
        drawn.root.remove();
        this.#drawn.delete(id);
      }
    for (const cell of cells) this.#run(cell);
  }

  show(id: string, body: HTMLElement) {
    this.#bodies.set(id, body);
    this.#dress(body);
    const drawn = this.#drawn.get(id);
    if (drawn) body.replaceChildren(drawn.root);
  }

  #give(name: string, value: unknown) {
    const json = JSON.stringify(value);
    const was = this.#values.get(name);
    if (was?.json === json) return;
    const variable =
      was?.variable ?? (this.#runtime.main as unknown as { variable(): Variable }).variable();
    variable.define(name, [], () => value);
    this.#values.set(name, { variable, json });
  }

  #run(cell: Cell) {
    const was = this.#drawn.get(cell.id);
    if (was?.cell.code === cell.code && was.cell.mode === cell.mode) return;
    if (was) this.#stop(was);
    const root = was?.root ?? document.createElement("div");
    root.replaceChildren();
    const drawn: Drawn = { cell, root, variables: [] };
    this.#drawn.set(cell.id, drawn);
    if (!was) this.#bodies.get(cell.id)?.replaceChildren(root);
    if (!cell.code.trim()) return;
    try {
      const { body, ...made } = transpile(cell.code, cell.mode as "js");
      // this frame's reason to be: a cell's code is text of the note
      const value = new Function(`return (${body}\n)`)();
      const state = { root, expanded: [], variables: drawn.variables };
      this.#runtime.define(state as never, { ...made, id: ++this.#count, body: value } as never);
    } catch (error) {
      const said = document.createElement("div");
      said.className = "observablehq--error";
      said.textContent = error instanceof Error ? error.message : String(error);
      root.append(said);
    }
  }

  /** Ends a cell's variables, which must draw nothing more. */
  #stop({ variables }: Drawn) {
    for (const variable of variables) {
      variable._observer = {};
      variable.delete();
    }
  }

  #dress(body: HTMLElement) {
    const theme = this.#theme;
    if (!theme) return;
    const { documentElement } = body.ownerDocument;
    documentElement.style.colorScheme = theme.scheme;
    body.style.color = theme.color;
    body.style.fontFamily = theme.font;
    body.style.fontSize = theme.size;
  }
}

/** What a cell gets that asks for an address: the frame may not (its Content-Security-Policy), and the
 * browser would say only that it failed. */
export const noNetwork = (): Promise<never> =>
  Promise.reject(
    new Error(
      "A live cell can't ask the network, nor the project's scripts, in the editor. The page that is built from this file can.",
    ),
  );

/** Runs the cells of the page that made this frame. */
export function start(page: string) {
  const cells = new Cells();
  Object.assign(window, { cells, fetch: noNetwork });
  window.addEventListener("message", (event: MessageEvent<NoteMessage>) => {
    if (event.source !== notePage() || event.origin !== page) return;
    if (event.data?.type === "note") cells.note(event.data);
  });
  notePage().postMessage({ type: "ready" }, page);
}

const { page } = addressed(location.hash);
if (page && window.parent !== window) {
  document.head.append(Object.assign(document.createElement("style"), { textContent: styles }));
  start(page);
}
