// A project's own terms: a table that says how a word is translated, or that it stays. The model is
// told the terms that a piece has, and its answer is checked for them.

import { Access, nameOf, parentUri, type Workspace } from "@statewalker/core.sdk";
import { Refusing } from "@statewalker/fragment.pdf-tools/tools";
import { FileContent } from "@statewalker/system.files/api";
import { decodeText, parseCsv } from "@statewalker/system.files/csv";
import { languageName } from "./languages.js";
import { wordsOf } from "./marks.js";

/** Looked for beside a document, and in the folders above it. */
export const TERMS = ["translation-terms.csv", "translation-terms.md"];
const LIMITS = { bytes: 1024 * 1024, terms: 5000, letters: 100 };

/** A word, and how it is written in the other language; the same: it stays as it is. */
export type Term = [word: string, written: string];

/** The terms that hold for the document at `uri`: of the table `given`, or of the nearest one. */
export async function termsFor(
  ws: Workspace,
  uri: string,
  { to, from, caller, given }: { to: string; from?: string; caller?: string; given?: string },
): Promise<Terms | undefined> {
  for (const at of given ? [given] : places(uri)) {
    // a table that the one who asks may not read is none for them
    if (!readable(ws, at, caller)) {
      if (given) throw new Refusing("not-found", { uri: given });
      continue;
    }
    const content = ws.resource(at).require(FileContent);
    const stats = await content.files.stats(content.path);
    if (stats?.kind !== "file") {
      if (given) throw new Refusing("not-found", { uri: given });
      continue;
    }
    const bytes = (stats.size ?? 0) > LIMITS.bytes ? undefined : await content.bytes();
    const terms = bytes && termsOf(nameOf(at), decodeText(bytes), to, from);
    if (!terms) throw new Refusing("no-terms", { file: nameOf(at) });
    return new Terms(terms);
  }
  return undefined;
}

export function readable(ws: Workspace, uri: string, caller?: string): boolean {
  try {
    ws.require(Access).assert(uri, "read", caller ? { caller } : {});
    return true;
  } catch {
    return false;
  }
}

function places(uri: string): string[] {
  const [, root = ""] = /^([a-z]+:\/\/[^/]+)/.exec(uri) ?? [];
  const made: string[] = [];
  for (let at = parentUri(uri); root && at.length >= root.length; at = parentUri(at)) {
    made.push(...TERMS.map((name) => `${at}/${name}`));
    if (at === root) break;
  }
  return made;
}

/** The rows of a table for one language. Its first row names the languages by their codes; undefined
 * when it does not. */
export function termsOf(name: string, text: string, to: string, from?: string): Term[] | undefined {
  const [head = [], ...rows] = /\.md$/i.test(name) ? tableOf(text) : parseCsv(text);
  const codes = head.map((cell) => codeOf(cell));
  const languages = codes.flatMap((code, i) => (code && i > 0 ? [i] : []));
  if (!languages.length || rows.length > LIMITS.terms) return undefined;
  const column = (language: string) => {
    const exact = codes.findIndex((code) => code?.toLowerCase() === language.toLowerCase());
    return exact >= 0
      ? exact
      : codes.findIndex((code) => code && baseOf(code) === baseOf(language));
  };
  // the first column has the words as the project writes them, unless the document is in another one
  const source = from ? Math.max(0, column(from)) : 0;
  const target = column(to);
  return rows.flatMap((row): Term[] => {
    const its = row.map((cell) => cell.trim().slice(0, LIMITS.letters));
    const word = its[source];
    if (!word) return [];
    const others = [0, ...languages].some((i) => i !== source && its[i]);
    const written = others ? its[target] : word;
    return written && target !== source ? [[word, written]] : [];
  });
}
const baseOf = (code: string) => code.split("-")[0]?.toLowerCase();
const codeOf = (cell: string) => {
  const code = cell.trim();
  return /^[a-z]{2,3}(?:-[a-z\d]{2,8})*$/i.test(code) && languageName(code) ? code : undefined;
};

/** The first table of a Markdown page. */
function tableOf(text: string): string[][] {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(
    (line) => /^[\s|:-]+$/.test(line) && /-/.test(line) && line.includes("|"),
  );
  if (at < 1) return [];
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/(?<!\\)\|$/, "")
      .split(/(?<!\\)\|/)
      .map((cell) =>
        cell
          .trim()
          .replace(/\\(.)/g, "$1")
          .replace(/^(\*\*|`|_|\*)(.+)\1$/, "$2"),
      );
  const rows = [cells(lines[at - 1] as string)];
  for (const line of lines.slice(at + 1)) {
    if (!line.includes("|")) break;
    rows.push(cells(line));
  }
  return rows;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const WORD = /[\p{L}\p{N}]+/gu;
/** Written without spaces between words. */
const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

export class Terms {
  /** By their words, with a space between. */
  readonly #terms = new Map<string, Term>();
  #longest = 0;
  readonly #joined: Term[] = [];

  constructor(terms: readonly Term[]) {
    for (const term of terms) {
      const words = plain(term[0]).match(WORD) ?? [];
      if (JOINED.test(term[0])) this.#joined.push(term);
      else if (words.length) {
        this.#terms.set(words.join(" "), term);
        this.#longest = Math.max(this.#longest, Math.min(words.length, 10));
      }
    }
  }

  /** Those that the text of a piece has; of two that begin at one word, the longer one. */
  of(text: string): Term[] {
    const its = wordsOf(text);
    const words = plain(its).match(WORD) ?? [];
    const found = new Set(this.#joined.filter(([word]) => its.includes(word)));
    for (let i = 0; i < words.length; ) {
      let many = Math.min(this.#longest, words.length - i);
      for (; many > 0; many--) {
        const there = words.slice(i, i + many).join(" ");
        const term = [there, there.replace(/s$/, ""), there.replace(/es$/, "")]
          .map((one) => this.#terms.get(one))
          .find((one) => one);
        if (!term) continue;
        found.add(term);
        break;
      }
      i += Math.max(1, many);
    }
    return [...found];
  }
}

/** The terms of a piece that `answer` does not follow. A word may have another ending, or be a part of
 * a longer one; one that stays is written as it is. */
export function unfollowed(terms: readonly Term[], answer: string): Term[] {
  const its = wordsOf(answer);
  const said = plain(its);
  return terms.filter(([word, written]) => {
    if (written === word || JOINED.test(written)) return !its.includes(written);
    return !(plain(written).match(WORD) ?? []).every((w) =>
      said.includes(w.slice(0, Math.max(3, Math.ceil(w.length * 0.7)))),
    );
  });
}
