// A piece of a document as the model sees it: its words, with a numbered mark where the formatting
// changes (`See <1>the offer</1> and <2/>.`). What a mark stands for never leaves the code, so an
// answer can neither change it nor add one.

/** What a mark stands for in the document. */
export type Mark =
  | {
      open: string;
      close: string;
      /** Only a look (bold): its words may lose it, when the model can't place it. */
      soft?: boolean;
    }
  | { alone: string };

export interface Piece {
  /** Its words, with marks. */
  text: string;
  /** The marks that may be lost. */
  soft?: readonly number[];
  /** What each mark stands for. It is never sent: it tells the marks of two documents apart. */
  is?: readonly string[];
  /** The heading it stands under. */
  under?: string;
}

/** A document taken apart. */
export interface Taken {
  pieces: Piece[];
  /** The document with these words in the places of the pieces; one without words stays as it was. */
  write(texts: readonly (string | undefined)[]): string | Uint8Array;
  /** As `write`, the same however the program that saved the file writes its XML. */
  steady?(texts: readonly (string | undefined)[]): string;
  /** Somebody signed the file: a changed one has no valid signature. */
  signed?: boolean;
  /** It keeps words that were taken out (tracked changes): they stay as they are. */
  tracked?: boolean;
}

/** One whose file is a text. */
export interface TakenText extends Taken {
  write(texts: readonly (string | undefined)[]): string;
}

export type Part = string | { open: number } | { close: number } | { alone: number };

const MARK = /<(\/?)(\d{1,4})(\/?)>/g;

/** Words of the document that look like a mark are none. */
export const literal = (text: string) => text.replace(/<(?=\/?\d{1,4}\/?>)/g, "&lt;");
const plain = (text: string) => text.replace(/&lt;(?=\/?\d{1,4}\/?>)/g, "<");

export function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const its of text.matchAll(MARK)) {
    if (its.index > at) parts.push(plain(text.slice(at, its.index)));
    const n = Number(its[2]);
    parts.push(its[1] ? { close: n } : its[3] ? { alone: n } : { open: n });
    at = its.index + its[0].length;
  }
  if (at < text.length) parts.push(plain(text.slice(at)));
  return parts;
}

/** The words alone. */
export const wordsOf = (text: string) =>
  partsOf(text)
    .filter((part) => typeof part === "string")
    .join("");

/** Whether there is anything to translate: a letter outside of the marks. */
export const hasWords = (text: string) => /\p{L}/u.test(wordsOf(text));

const placeholders = (text: string) =>
  (wordsOf(text).match(/\$?\{[\w.]{1,60}\}|%(?:\d\$)?[sd@]/g) ?? []).sort().join(" ");
const addresses = (text: string) => wordsOf(text).match(/\bhttps?:\/\/|\bwww\./gi)?.length ?? 0;

/** What is wrong with `answer` as the translation of `piece`, said to the model; undefined when it
 * can be put in its place. `lenient`: marks that only change the look may be missing. */
export function wrongIn(piece: Piece, answer: string, lenient = false): string | undefined {
  if (!hasWords(answer)) return "it has no words";
  // a document can ask for a longer text than a translation is
  if (answer.length > 5 * piece.text.length + 200) return "it is much longer than the text";
  const wanted = new Map<string, number>();
  for (const part of partsOf(piece.text))
    if (typeof part !== "string") wanted.set(JSON.stringify(part), 1);
  const open: number[] = [];
  for (const part of partsOf(answer)) {
    if (typeof part === "string") continue;
    const key = JSON.stringify(part);
    if (!wanted.get(key)) return "it has a mark that the text has not, or has one twice";
    wanted.set(key, 0);
    if ("open" in part) open.push(part.open);
    if ("close" in part && open.pop() !== part.close) return "its marks are crossed";
  }
  if (open.length) return "a mark is not closed";
  const soft = new Set(lenient ? piece.soft : []);
  for (const [key, left] of wanted) {
    if (!left) continue;
    const [n] = Object.values(JSON.parse(key) as Record<string, number>);
    if (!soft.has(n as number)) return `the mark ${n} is missing`;
  }
  if (placeholders(answer) !== placeholders(piece.text)) return "a placeholder was changed";
  if (addresses(answer) > addresses(piece.text)) return "it has an address that the text has not";
  return undefined;
}

/** Builds the text of a piece, and keeps what its marks stand for. */
export class Marked {
  readonly marks: Mark[] = [];
  /** How many marks of the source were looked for and not closed. */
  missed = 0;
  #text = "";

  say(words: string): void {
    this.#text += literal(words);
  }
  alone(source: string): void {
    this.marks.push({ alone: source });
    this.#text += `<${this.marks.length}/>`;
  }
  pair(mark: { open: string; close: string; soft?: boolean }, inside: () => void): void {
    const n = this.marks.push(mark);
    this.#text += `<${n}>`;
    inside();
    this.#text += `</${n}>`;
  }

  get piece(): Piece {
    const soft = this.marks.flatMap((m, i) => ("soft" in m && m.soft ? [i + 1] : []));
    const is = this.marks.map((m) => ("alone" in m ? m.alone : `${m.open}\u0000${m.close}`));
    return {
      text: this.#text,
      ...(soft.length ? { soft } : {}),
      ...(is.length ? { is } : {}),
    };
  }

  /** `text` with the marks' own source again; `written`: how words are written there. */
  written(text: string, written: (words: string, first: boolean) => string): string {
    return partsOf(text)
      .map((part, i) => {
        if (typeof part === "string") return written(part, i === 0);
        const [n] = Object.values(part);
        const mark = this.marks[(n as number) - 1];
        if (!mark) return "";
        if ("alone" in mark) return mark.alone;
        return "close" in part ? mark.close : mark.open;
      })
      .join("");
  }
}
