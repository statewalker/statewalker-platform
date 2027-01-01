// A text that is written in its place: a field that lies over the drawing just where the text is, in
// the same letters, as wide as its column. The field has the caret, and no words to be seen: the
// drawing draws them, so that lines break where they will be broken. A browser breaks about one text
// in thirty elsewhere, by a hundredth of a pixel.

import { FONTS } from "../src/layers.js";
import { kindOf, type Lines } from "../src/model/kinds.js";
import { type Matrix, SAME, times } from "../src/model/matrix.js";
import { BLACK } from "../src/model/parts.js";
import type { Node, Style } from "../src/model/scene.js";

export interface TextProps {
  text: string;
  w?: number;
  size?: number;
  weight?: number;
  align?: "left" | "center" | "right";
  lead?: number;
}
const layoutOf = (props: TextProps): Lines =>
  kindOf({ kind: "text" } as Node).text?.({ kind: "text", props } as Node) as Lines;

export class Typing {
  readonly field: HTMLTextAreaElement;
  #over = false;

  constructor(
    within: HTMLElement,
    readonly options: {
      props: TextProps;
      /** From its own coordinates to the drawing's. */
      m: Matrix;
      style?: Style | undefined;
      label: string;
      /** What is written now. */
      typed(props: TextProps): void;
      /** It is over, once. */
      done(text: string): void;
    },
  ) {
    const { props, style, label } = options;
    const field = document.createElement("textarea");
    this.field = field;
    field.value = props.text;
    field.setAttribute("aria-label", label);
    field.spellcheck = false;
    field.className =
      "absolute m-0 block resize-none overflow-hidden border-0 bg-transparent p-0 outline-none";
    const { size, weight, height, align } = layoutOf(props);
    Object.assign(field.style, {
      // where it is, its matrix says, also in a page that is written from the right
      inset: "0 auto auto 0",
      transformOrigin: "0 0",
      // MapLibre draws letters in these, one font beside the other
      fontFamily: [...FONTS.map((f) => `"${f}"`), "system-ui", "sans-serif"].join(", "),
      fontSize: `${size}px`,
      fontWeight: String(weight),
      lineHeight: `${height}px`,
      textAlign: align,
      letterSpacing: "0",
      fontKerning: "normal",
      whiteSpace: props.w === undefined ? "pre" : "pre-wrap",
      overflowWrap: "break-word",
      color: "transparent",
      caretColor: style?.fill ?? BLACK,
    });
    field.addEventListener("input", () => this.#fit());
    field.addEventListener("blur", () => this.end());
    field.addEventListener("keydown", (e) => {
      // what it holds is kept: undo takes it back
      const over = e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey));
      e.stopPropagation();
      if (!over) return;
      e.preventDefault();
      this.end();
    });
    for (const type of ["pointerdown", "dblclick", "keyup"] as const)
      field.addEventListener(type, (e) => e.stopPropagation());
    within.append(field);
    this.#fit();
    this.place(SAME);
  }

  get #now(): TextProps {
    return { ...this.options.props, text: this.field.value };
  }
  /** As large as its text. */
  #fit(): void {
    const { lines, height, width } = layoutOf(this.#now);
    // the caret stands after the last letter
    const room = this.options.props.w === undefined ? 2 : 0;
    this.field.style.width = `${width + room}px`;
    this.field.style.height = `${lines.length * height}px`;
    this.options.typed(this.#now);
  }
  /** `m`: from the drawing to the screen. */
  place(m: Matrix): void {
    this.field.style.transform = `matrix(${times(m, this.options.m).join(",")})`;
  }
  focus(): void {
    this.field.focus({ preventScroll: true });
    this.field.select();
  }
  /** What was written is told. It stays in sight until it is removed. */
  end(): void {
    if (this.#over) return;
    this.#over = true;
    this.field.readOnly = true;
    this.field.style.pointerEvents = "none";
    this.options.done(this.field.value);
  }
  remove(): void {
    this.#over = true;
    this.field.remove();
  }
}
