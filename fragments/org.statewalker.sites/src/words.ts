// Text compared without a model: whether words stand in a text, whether a number does, and which
// passages speak of something (BM25, by the words' first letters).

/** A text's fingerprint: 64 bits, as two FNV-1a runs. */
export function hashOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ ((c << 7) | (c >> 9)), 0x5bd1e995);
    b ^= b >>> 15;
  }
  return (a >>> 0).toString(36).padStart(7, "0") + (b >>> 0).toString(36).padStart(7, "0");
}

/** A text as it is compared: the marks of Markdown, quotes, dashes and spaces are no difference. */
export const plain = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\\([^\p{L}\p{N}\s])/gu, "$1")
    .replace(/[*_`~|#>]+/g, " ")
    .replace(/[“”„«»"‘’‚‹›]/g, "'")
    .replace(/[‐-―−]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Whether `text` holds the words `quote`, as they are. */
export function holds(text: string, quote: string): boolean {
  const words = plain(quote);
  return words.length > 0 && plain(text).includes(words);
}

// ---- numbers ---------------------------------------------------------------------------------

const NUMBER = /\d{1,3}(?:[ \u00a0\u202f'’.,]\d{3})+(?![\d])(?:[.,]\d+)?|\d+(?:[.,]\d+)*/g;
const value = (digits: string) => String(Number(digits));

/** The values a written number can have: "1.250" is 1250, or 1.25. A date or a version, "12.03.2026", is its parts. */
function valuesOf(token: string): { any: string[] } | { all: string[] } {
  const text = token.replace(/[ \u00a0\u202f'’]/g, "");
  const marks = text.match(/[.,]/g) ?? [];
  const parts = text.split(/[.,]/);
  if (!marks.length) return { any: [value(text)] };
  const grouped = parts.slice(1).every((p) => p.length === 3) && (parts[0] ?? "").length <= 3;
  const last = marks.at(-1);
  const whole = parts.slice(0, -1);
  if (marks.length === 1) {
    const decimal = value(`${parts[0]}.${parts[1]}`);
    return { any: grouped && parts[0] !== "0" ? [value(parts.join("")), decimal] : [decimal] };
  }
  if (grouped && marks.every((m) => m === last)) return { any: [value(parts.join(""))] };
  // "1,250.50": groups, then decimals
  if (marks.slice(0, -1).every((m) => m !== last) && whole.slice(1).every((p) => p.length === 3))
    return { any: [value(`${whole.join("")}.${parts.at(-1)}`)] };
  return { all: parts.map(value) };
}

/** The numbers that stand in `text`, each as every value it can have. */
export function numbersIn(text: string): Set<string> {
  const found = new Set<string>();
  for (const [token] of text.matchAll(NUMBER)) {
    const v = valuesOf(token);
    for (const n of "any" in v ? v.any : v.all) found.add(n);
  }
  return found;
}

/** The numbers of `text` that `known` does not have, as they are written. Digits within a word
 * ("A2UI", "i18n") are part of a name. */
export function unknownNumbers(text: string, known: ReadonlySet<string>): string[] {
  return [...text.matchAll(NUMBER)].flatMap(({ 0: token, index }) => {
    const [before, after] = [text.slice(0, index), text.slice(index + token.length)];
    if (/\p{L}$/u.test(before) && /^\p{L}/u.test(after)) return [];
    const v = valuesOf(token);
    const ok = "any" in v ? v.any.some((n) => known.has(n)) : v.all.every((n) => known.has(n));
    return ok ? [] : [token];
  });
}

/** One written number's value, when it has only one or its first reading is meant. */
export function numberOf(text: string): number | undefined {
  const [token, more] = [...text.matchAll(NUMBER)].map(([t]) => t);
  if (!token || more) return undefined;
  const v = valuesOf(token);
  if (!("any" in v)) return undefined;
  const sign = /^\s*[-−]/.test(text) ? -1 : 1;
  return sign * Number(v.any[0]);
}

/** Words of `text` that look like names (a capital, not at the start of a sentence) and stand
 * nowhere in `source`: whoever judges the text looks at them. */
export function unknownNames(text: string, source: string): string[] {
  const known = new Set(plain(source).split(/[^\p{L}\p{N}]+/u));
  const names = new Set<string>();
  for (const m of text.matchAll(/(?<=[\p{L}\p{N},;)]\s)\p{Lu}[\p{L}\p{N}]+/gu))
    if (!known.has(plain(m[0]))) names.add(m[0]);
  return [...names];
}

// ---- search ----------------------------------------------------------------------------------

/** The first letters say enough: "budget", "budgets", "Budgetierung". A number counts whole. */
const STEM = 6;
export function termsOf(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/\p{N}+|\p{L}+/gu) ?? []
  )
    .filter((w) => w.length > 1 || /\p{N}/u.test(w))
    .map((w) => (/^\p{N}/u.test(w) ? w : w.slice(0, STEM)));
}

/** Whether two sentences have nearly the same words, and the same numbers: they may say the
 * same, or the opposite. */
export function alike(a: string, b: string): boolean {
  const numbers = (text: string) => [...numbersIn(text)].sort().join(" ");
  if (numbers(a) !== numbers(b)) return false;
  const [one, two] = [new Set(termsOf(a)), new Set(termsOf(b))];
  const both = [...one].filter((w) => two.has(w)).length;
  return both > 0 && both / (one.size + two.size - both) >= ALIKE;
}
const ALIKE = 0.8;

const K1 = 1.2;
const B = 0.75;

/** Passages by the words they hold, asked again and again. */
export class Finder<T> {
  #items: T[];
  #lengths: number[] = [];
  #average = 1;
  /** By word: the passages that hold it, and how often. */
  #found = new Map<string, Map<number, number>>();

  constructor(items: readonly T[], textOf: (item: T) => string) {
    this.#items = [...items];
    this.#items.forEach((item, i) => {
      const terms = termsOf(textOf(item));
      this.#lengths.push(terms.length);
      for (const term of terms) {
        const where = this.#found.get(term) ?? new Map<number, number>();
        this.#found.set(term, where.set(i, (where.get(i) ?? 0) + 1));
      }
    });
    const total = this.#lengths.reduce((n, l) => n + l, 0);
    this.#average = Math.max(1, total / Math.max(1, items.length));
  }

  /** The passages that speak most of `query`, the best first. */
  find(query: string, limit: number): { item: T; score: number }[] {
    const scores = new Map<number, number>();
    const n = this.#items.length;
    for (const term of new Set(termsOf(query))) {
      const where = this.#found.get(term);
      if (!where) continue;
      const weight = Math.log(1 + (n - where.size + 0.5) / (where.size + 0.5));
      for (const [i, count] of where) {
        const long = 1 - B + (B * (this.#lengths[i] ?? 0)) / this.#average;
        scores.set(i, (scores.get(i) ?? 0) + (weight * count * (K1 + 1)) / (count + K1 * long));
      }
    }
    return [...scores]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, limit)
      .map(([i, score]) => ({ item: this.#items[i] as T, score }));
  }
}
