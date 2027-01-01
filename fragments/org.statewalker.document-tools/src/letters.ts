// What the fonts can write of a text.

/** Of a font: the first and the last of each run of letters it has. */
export type Ranges = readonly (readonly [number, number])[];

/** A piece of a text, and whether it is in letters of one width. */
export interface Written {
  text: string;
  mono: boolean;
}

/** Signs that neither font has, as others say them. */
const SAID: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "↔": "<->",
  "⇒": "=>",
  "⇐": "<=",
  "☑": "[x]",
  "✓": "[x]",
  "✔": "[x]",
  "✅": "[x]",
  "☐": "[ ]",
  "‑": "-",
  "─": "-",
  "━": "-",
  "═": "=",
  "│": "|",
  "┃": "|",
  "║": "|",
  "▲": "^",
  "▼": "v",
  "▶": ">",
  "◀": "<",
};
/** Corners and crossings of lines. */
const isCorner = (code: number) => code >= 0x250c && code <= 0x254b;
/** What only says how the letter before it is to look. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}/gu;
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is taken out
const CONTROLS = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

/** A word as long as pages takes the layout time that grows with its square: it may be cut. */
const cuttable = (text: string) =>
  text.replace(/\S{100,}/g, (word) => word.replace(/.{50}(?=.)/gu, "$&\u200b"));

const within = (ranges: Ranges) => {
  const all = new Set<number>();
  for (const [from, to] of ranges) for (let code = from; code <= to; code++) all.add(code);
  return all;
};

/** Cuts texts by the font that has their letters, and keeps what neither has. */
export class Letters {
  readonly missing = new Set<string>();
  readonly #text: Set<number>;
  readonly #mono: Set<number>;
  constructor(text: Ranges, mono: Ranges) {
    this.#text = within(text);
    this.#mono = within(mono);
  }

  written(given: string, mono: boolean): Written[] {
    const text = given.normalize("NFC").replace(UNSEEN, "").replace(CONTROLS, "");
    const [own, other] = mono ? [this.#mono, this.#text] : [this.#text, this.#mono];
    const pieces: Written[] = [];
    const add = (text: string, mono: boolean) => {
      const last = pieces.at(-1);
      if (last?.mono === mono) last.text += text;
      else pieces.push({ text, mono });
    };
    for (const letter of text) {
      const code = letter.codePointAt(0) as number;
      if (own.has(code) || letter === "\n") add(letter, mono);
      else if (other.has(code)) add(letter, !mono);
      else {
        const said = SAID[letter] ?? (isCorner(code) ? "+" : undefined);
        if (!said) this.missing.add(letter);
        add(said ?? letter, mono);
      }
    }
    return pieces.map(({ text, mono }) => ({ text: cuttable(text), mono }));
  }
}
