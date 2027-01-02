// Words looked for in a text as a person reads it: in any case, over the end of a line, with the
// letters that were printed as one (the "fi" of some fonts) or cut by a hyphen.

/** A part of a text, by its letters. */
export interface Found {
  from: number;
  /** After its last. */
  to: number;
  /** Which of the words it is. */
  word: number;
}

/** Nothing that is seen: soft hyphens, what PDFium has for one, marks of no width. */
const UNSEEN = /(?!\s)[\p{Cc}\u00ad\u200b-\u200d\u2060\ufeff\ufffe]/u;
const HYPHEN = /[-\u2010-\u2013\u2212]/u;
/** Signs that are written in several ways: a keyboard has the plain one, a printed text the other. */
const SIGNS: Record<string, string> = {
  ...{ "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u02bc": "'", "\u2032": "'" },
  ...{ "\u00b4": "'", "`": "'", "\uff07": "'" },
  ...{ "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u201f": '"', "\u2033": '"' },
};
const LINE = /[\r\n]/u;
const SPACE = /\s/u;

const MARK = /\p{M}/u;
/** A text to look in, and for each of its letters the first of the given ones it was, and the last. */
function folded(letters: readonly string[]) {
  let text = "";
  const at: number[] = [];
  const end: number[] = [];
  const add = (its: string, i: number, last = i) => {
    text += its;
    for (let n = 0; n < its.length; n++) {
      at.push(i);
      end.push(last);
    }
  };
  for (let i = 0; i < letters.length; i++) {
    const letter = letters[i] as string;
    if (!letter) continue;
    if (UNSEEN.test(letter) || HYPHEN.test(letter)) {
      // a word cut at the end of a line goes on in the next
      let next = i + 1;
      while (SPACE.test(letters[next] ?? "")) next++;
      if (letters.slice(i + 1, next).some((l) => LINE.test(l))) i = next - 1;
      continue;
    }
    if (SPACE.test(letter)) {
      if (!text.endsWith(" ")) add(" ", i);
    } else {
      // an accent may be a letter of its own after the one it stands on
      let last = i;
      while (MARK.test(letters[last + 1] ?? "")) last++;
      const whole = letters.slice(i, last + 1).join("");
      const said = SIGNS[whole] ?? whole;
      add(said.normalize("NFKC").toLowerCase().normalize("NFKC"), i, last);
      i = last;
    }
  }
  return { text, at, end };
}

/** The letters without the spaces between those that stand apart, one to a box as in a form, or
 * s p a c e d; undefined when there are none such. */
function closed(letters: readonly string[]): readonly string[] | undefined {
  const made = [...letters];
  let any = false;
  const seen = (i: number) => i < letters.length && !SPACE.test(letters[i] as string);
  for (let i = 0; i < letters.length; i++) {
    if (!seen(i) || seen(i + 1) || (i > 0 && seen(i - 1))) continue;
    const alone = [i];
    for (let next = i + 1; next < letters.length; next++) {
      if (LINE.test(letters[next] as string)) break;
      if (!seen(next)) continue;
      if (seen(next + 1)) break;
      alone.push(next);
    }
    if (alone.length < APART) continue;
    any = true;
    const last = alone.at(-1) as number;
    for (let j = i; j < last; j++) if (!seen(j)) made[j] = "";
    i = last;
  }
  return any ? made : undefined;
}
/** So many single letters are a word. */
const APART = 3;

const LETTER = /[\p{L}\p{N}\p{M}]/u;

export class Words {
  readonly #any: (RegExp | undefined)[];
  readonly #whole: boolean;

  constructor(words: readonly string[], whole = false) {
    this.#whole = whole;
    this.#any = words.map((word) => {
      // a file may have no letter for a space
      const parts = folded([...word.normalize("NFC")])
        .text.trim()
        .split(" ")
        .filter(Boolean);
      const its = parts.map((p) => p.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")).join(" ?");
      return its ? new RegExp(its, "gu") : undefined;
    });
  }

  /** Each place in a text, given letter by letter. */
  in(letters: readonly string[]): Found[] {
    const found = this.#in(letters);
    const near = closed(letters);
    for (const its of near ? this.#in(near) : [])
      if (!found.some((f) => f.word === its.word && f.from < its.to && its.from < f.to))
        found.push(its);
    return found.sort((a, b) => a.from - b.from || a.to - b.to);
  }
  #in(letters: readonly string[]): Found[] {
    const { text, at, end: last } = folded(letters);
    return this.#any.flatMap((pattern, word) =>
      pattern
        ? [...text.matchAll(pattern)].flatMap(({ 0: its, index }) => {
            const end = index + its.length;
            if (this.#whole && !(edge(text, index) && edge(text, end))) return [];
            return [{ from: at[index] as number, to: (last[end - 1] as number) + 1, word }];
          })
        : [],
    );
  }
  has = (text: string) => this.in([...text.normalize("NFC")]).length > 0;
  /** As `has`, also where the words are written as in an address: "John%20Smith". */
  hasAny = (text: string) => this.has(text) || this.has(plain(text));

  /** The text with something else in the place of each word. */
  without(text: string, instead: string): string {
    const letters = [...text.normalize("NFC")];
    let made = "";
    let done = 0;
    for (const { from, to } of this.in(letters)) {
      if (from >= done) made += letters.slice(done, from).join("") + instead;
      done = Math.max(done, to);
    }
    return made + letters.slice(done).join("");
  }
}

/** Is a text's place between two words, or at the start or the end of one? */
const edge = (text: string, at: number) =>
  !(LETTER.test(text.charAt(at - 1)) && LETTER.test(text.charAt(at)));

/** An address as a person reads it. */
function plain(address: string): string {
  const read = address.replace(/(?:%[\da-f]{2})+/gi, (codes) => {
    const bytes = codes
      .slice(1)
      .split("%")
      .map((code) => Number.parseInt(code, 16));
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
    } catch {
      // as old programs wrote them
      return String.fromCharCode(...bytes);
    }
  });
  return read.replace(/[+_]/g, " ");
}
