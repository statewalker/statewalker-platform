// A Markdown text taken apart: paragraphs, headings, list items, cells of tables, and the titles in
// its front matter. All else (code, formulas, links' addresses, markup) keeps its letters. It reads the
// source line by line, because a parsed tree does not say how the source was written.

import { hasWords, Marked, type Piece, type TakenText } from "./marks.js";
import { inOneLine, withoutTail } from "./spaces.js";
import { closer } from "./tags.js";

/** How far the end of a mark is looked for, and how deep marks go: a file may be made to be slow. */
const FAR = 20_000;
const DEEP = 12;
/** So many marks of a paragraph may open and not close; more of them are read as words. */
const MISSES = 300;
/** Stands round a line break that is kept, with what the next line begins with. */
const BREAK = "\u0001";

// ---- inside a paragraph ---------------------------------------------------------------------------

const WORD = /[\p{L}\p{N}_]/u;
const VOID = /^(?:area|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
/** HTML whose inside is no text to translate. */
const WHOLE = /^(?:code|kbd|samp|var|script|style|pre|svg|math)$/i;

/** Where the code ends that begins with the backticks at `at`; after them when it does not. */
function codeEnd(text: string, at: number): number {
  let from = at;
  while (text[from] === "`") from++;
  const run = text.slice(at, from);
  const its = text.indexOf(run, from);
  return its < 0 || its > at + FAR ? from : its + run.length;
}

/** Where the bracket that `at` opens ends; -1 when it does not. */
function closing(text: string, at: number, open: string, close: string): number {
  let depth = 0;
  const end = Math.min(text.length, at + FAR);
  for (let i = at; i < end; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "`") {
      i = codeEnd(text, i) - 1;
    } else if (c === open) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

/** Where the `mark` that opened before `from` closes. */
function closeOf(text: string, from: number, mark: string): number {
  const c = mark[0] as string;
  const end = Math.min(text.length, from + FAR);
  for (let i = from; i < end; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "`") {
      i = codeEnd(text, i) - 1;
    } else if (text[i] === c) {
      let run = 1;
      while (text[i + run] === c) run++;
      const after = text[i + run] ?? " ";
      if (
        (run === mark.length || run === 3) &&
        !/\s/.test(text[i - 1] ?? " ") &&
        i > from &&
        !(c === "_" && WORD.test(after))
      )
        return i + run - mark.length;
      i += run - 1;
    }
  }
  return -1;
}

/** Where the formula ends that begins at `at` with `\\[` or `\\(`; -1 when it is a bracket, which is
 * written so, too. */
function solvedAt(text: string, at: number): number {
  const close = text[at + 1] === "[" ? "]" : ")";
  const end = Math.min(text.length, at + FAR);
  for (let i = at + 2; i < end; i++) {
    if (text[i] !== "\\") continue;
    if (text[i + 1] === close) return isFormula(text.slice(at + 2, i)) ? i + 2 : -1;
    i++;
  }
  return -1;
}
/** Whether it has signs of a formula, and no link, or no words. */
const isFormula = (its: string) =>
  (/^\s|[=^{}]|\\[a-z]{2}/i.test(its) && !/\]\([^()\s]*[/#.]/.test(its)) || !/\p{L}{2}/u.test(its);

const ALONE = [
  // formulas
  /^\$\$[^$]+\$\$/,
  /^\$(?=\S)(?:\\.|[^$\\\n])*?[^\s\\$]\$(?!\d)/,
  // a footnote's number, a picture of a wiki
  /^\[\^[^\]\s]+\]/,
  /^!\[\[[^\]\n]+\]\]/,
  /^\[\[[^\]|\\\n]+\]\]/,
  // what a template fills in
  /^\{\{.*?\}\}/,
  /^\{%.*?%\}/,
  /^<!--[\s\S]*?-->/,
  // addresses
  /^<(?:[a-z][a-z0-9+.-]*:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/i,
  /^(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?'")\]*_]/i,
  // :smile:
  /^:[a-z0-9_+-]{2,40}:(?!\w)/,
];

/** Takes the words of `text` apart. `refs`: the names of the links the document defines. */
export function inline(
  out: Marked,
  text: string,
  refs: ReadonlySet<string> = new Set(),
  depth = 0,
): void {
  let said = "";
  const ends = closer(text);
  const flush = () => {
    if (said) out.say(said);
    said = "";
  };
  const within = (mark: { open: string; close: string; soft?: boolean }, inner: string) => {
    flush();
    out.pair(mark, () => inline(out, inner, refs, depth + 1));
  };
  const alone = (source: string) => {
    flush();
    out.alone(source);
  };
  const missed = () => out.missed++ && false;
  for (let i = 0; i < text.length; ) {
    const c = text[i] as string;
    const looks = out.missed < MISSES;
    const rest = () => text.slice(i, i + FAR);
    if (c === "\\") {
      const next = text[i + 1] ?? "";
      if (looks && (next === "[" || next === "(")) {
        const end = solvedAt(text, i);
        if (end > 0) {
          // a line that breaks in it breaks there again
          alone(text.slice(i, end).replaceAll(BREAK, ""));
          i = end;
          continue;
        }
        missed();
      }
      if (/[!-/:-@[-`{-~]/.test(next)) {
        said += next;
        i += 2;
        continue;
      }
    }
    if (c === BREAK) {
      const end = text.indexOf(BREAK, i + 1);
      alone(text.slice(i + 1, end < 0 ? text.length : end));
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (c === "`" && looks) {
      const run = /^`+/.exec(rest())?.[0] as string;
      let end = text.indexOf(run, i + run.length);
      while (end >= 0 && text[end + run.length] === "`") {
        while (text[end] === "`") end++;
        end = text.indexOf(run, end);
      }
      if (end >= 0) {
        alone(text.slice(i, end + run.length));
        i = end + run.length;
        continue;
      }
      missed();
      said += run;
      i += run.length;
      continue;
    }
    if (looks && "$[!{<hwHW:".includes(c) && !(/[hw:]/i.test(c) && WORD.test(text[i - 1] ?? " "))) {
      const its = ALONE.map((a) => a.exec(rest())?.[0]).find(Boolean);
      if (its) {
        alone(its);
        i += its.length;
        continue;
      }
      if ("${<".includes(c)) missed();
    }
    const nested = looks && depth < DEEP;
    if (nested && (c === "[" || (c === "!" && text[i + 1] === "["))) {
      const wiki = /^\[\[([^\]|\\\n]+\\?\|)([^\]\n]+)\]\]/.exec(rest());
      if (wiki) {
        within({ open: `[[${wiki[1]}`, close: "]]" }, wiki[2] as string);
        i += wiki[0].length;
        continue;
      }
      const from = c === "!" ? i + 1 : i;
      const end = closing(text, from, "[", "]");
      if (end > 0) {
        const inner = text.slice(from + 1, end);
        let close = "";
        let to = end + 1;
        if (text[to] === "(") {
          const its = closing(text, to, "(", ")");
          if (its > 0) {
            close = text.slice(end, its + 1);
            to = its + 1;
          }
        } else {
          const ref = /^\[([^\]]*)\]/.exec(text.slice(to, to + 1000));
          const name = ref?.[1] || inner;
          if (refs.has(name.trim().toLowerCase())) {
            close = `][${name}]`;
            to += ref ? ref[0].length : 0;
          }
        }
        if (close) {
          within({ open: text.slice(i, from + 1), close }, inner);
          i = to;
          continue;
        }
      }
      missed();
    }
    if (c === "<") {
      const tag = /^<(\/?)([a-z][a-z0-9-]*)(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?>/i.exec(rest());
      if (tag) {
        const [all, last, name = ""] = tag;
        const end = last || all.endsWith("/>") || VOID.test(name) || !nested ? -1 : ends(name, i);
        if (end > 0) {
          const close = text.slice(end, end + name.length + 3);
          const inner = text.slice(i + all.length, end);
          if (WHOLE.test(name)) alone(all + inner + close);
          else within({ open: all, close }, inner);
          i = end + close.length;
        } else {
          alone(all);
          i += all.length;
        }
        continue;
      }
    }
    if ("*_~=".includes(c)) {
      const run = /^(\*{1,3}|_{1,3}|~~|==)/.exec(rest())?.[0];
      const next = text[i + (run?.length ?? 0)] ?? " ";
      if (
        run &&
        nested &&
        !/\s/.test(next) &&
        next !== c &&
        !(c === "_" && WORD.test(text[i - 1] ?? " "))
      ) {
        const end = closeOf(text, i + run.length, run);
        if (end > 0) {
          within({ open: run, close: run, soft: true }, text.slice(i + run.length, end));
          i = end + run.length;
          continue;
        }
        missed();
      }
      let n = 1;
      while (text[i + n] === c) n++;
      said += text.slice(i, i + n);
      i += n;
      continue;
    }
    said += c;
    i++;
  }
  flush();
}

/** Words as Markdown writes them, where nothing of them is markup. `start`: they begin a block. */
export function escaped(words: string, { start = false, cell = false } = {}): string {
  let text = inOneLine(words)
    .replace(/[\\`*[]/g, "\\$&")
    .replace(/(?<![\p{L}\p{N}_])_|_(?![\p{L}\p{N}_])/gu, "\\_")
    .replace(/<(?=[a-z/!?])/gi, "\\<")
    .replace(/~(?=~)|=(?==)|\{(?=[{%])/g, "\\$&");
  if ((text.match(/\$/g)?.length ?? 0) > 1) text = text.replace(/\$/g, "\\$");
  if (cell) text = text.replace(/\|/g, "\\|");
  if (start)
    text = text
      .replace(/^(\s*)([#>+|=~-]|:::)/, "$1\\$2")
      .replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
  return text;
}

// ---- its lines ------------------------------------------------------------------------------------

const RULE = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^[ \t]*>[ \t]?(?:\[![\w-]+\][+-]?[ \t]*)?/;
const ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/;
/** The line under the head of a table. */
const isRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .every((cell) => /^:?-+:?$/.test(cell.trim()));
const DEFINED = /^\[([^\]^][^\]]*)\]:[ \t]*\S/;
/** HTML that stands by itself: no paragraph goes on into it. */
const BLOCK =
  /^<\/?(?:address|article|aside|blockquote|body|caption|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|iframe|legend|li|main|menu|nav|ol|p|section|summary|table|tbody|td|tfoot|th|thead|title|tr|ul)\b/i;
const NOTE = /^\[\^[^\]\s]+\]:[ \t]*/;
/** Lines up to the one where such a block ends are no text. */
const CLOSED: [RegExp, RegExp][] = [
  [/^<!--/, /-->/],
  [/^<(?:script|style|pre|svg|math)\b/i, /<\/(?:script|style|pre|svg|math)>/i],
  [/^\$\$(?!.*\$\$)/, /\$\$/],
];
/** The end of a formula between `\\[` and `\\]`. The first is how a bracket is written, too. */
const SOLVED = /(?<!\\)\\\]/;

/** What ends a heading: signs of its level, and its name. */
function tailOf(heading: string): string {
  let its = withoutTail(heading);
  const name = its.endsWith("}") ? its.lastIndexOf("{#") : -1;
  if (name >= 0 && /^[\w-]+$/.test(its.slice(name + 2, -1))) its = withoutTail(its.slice(0, name));
  let signs = its.length;
  while (its[signs - 1] === "#") signs--;
  if (signs < its.length && /[ \t]/.test(its[signs - 1] ?? ""))
    its = withoutTail(its.slice(0, signs));
  return heading.slice(its.length);
}
/** A line in a quote so deep: no more signs of one than these are none of its text. */
function quoted(line: string, deep: number): { head: string; rest: string } {
  let rest = line.trimStart();
  for (let n = 0; n < deep && rest.startsWith(">"); n++) rest = rest.slice(1).trimStart();
  return { head: line.slice(0, line.length - rest.length), rest };
}
/** How a line breaks that does not go on into the next. */
function breakOf(line: string): string | undefined {
  let spaces = 0;
  while (line[line.length - 1 - spaces] === " ") spaces++;
  return spaces > 1 ? line.slice(-spaces) : line.endsWith("\\") ? "\\" : undefined;
}

/** What a line stands in (quotes, a list), and what is left of it. */
function headOf(line: string): { head: string; rest: string; item: boolean } {
  let head = "";
  let rest = line;
  let item = false;
  if (!RULE.test(line))
    for (let i = 0; i < DEEP; i++) {
      const its = QUOTE.exec(rest) ?? ITEM.exec(rest);
      if (!its) break;
      item ||= !/^[ \t]*>/.test(its[0]);
      head += its[0];
      rest = rest.slice(its[0].length);
    }
  const space = /^[ \t]*/.exec(rest)?.[0] ?? "";
  return { head: head + space, rest: rest.slice(space.length), item };
}

/** The cells of a row, each with the bars and spaces before it; the last is what ends it. */
function cellsOf(row: string): { before: string; text: string }[] {
  const cells: { before: string; text: string }[] = [];
  let text = "";
  let before = "";
  const end = () => {
    const space = /^\s*/.exec(text)?.[0] ?? "";
    const its = text.trim();
    cells.push({ before: before + space, text: its });
    before = text.slice(space.length + its.length);
    text = "";
  };
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && i + 1 < row.length) text += `${row[i]}${row[++i]}`;
    else if (row[i] === "|") {
      end();
      before += "|";
    } else text += row[i];
  }
  end();
  cells.push({ before, text: "" });
  return cells;
}

/** The names in front matter whose values are read by people. */
const TITLES =
  /^((?:title|subtitle|description|summary|excerpt|abstract|caption|tagline|sidebar_label):[ \t]+)(\S.*)$/;

type Chunk = string | { piece: Piece; written: (text: string) => string; source: string };

export function markdownPieces(source: string): TakenText {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.replaceAll(BREAK, "").split(/\r?\n/);
  const refs = new Set<string>();
  for (const line of lines) {
    const its = DEFINED.exec(line.trim());
    if (its) refs.add((its[1] as string).trim().toLowerCase());
  }
  const chunks: Chunk[] = [];
  let under = "";
  /** Of each line, the next one from it on that ends a formula, and the next empty one. */
  const solved = new Uint32Array(lines.length + 1).fill(lines.length);
  const empty = new Uint32Array(lines.length + 1).fill(lines.length);
  for (let n = lines.length - 1; n >= 0; n--) {
    const line = lines[n] as string;
    solved[n] = SOLVED.test(line) ? n : (solved[n + 1] as number);
    empty[n] = line.trim() ? (empty[n + 1] as number) : n;
  }
  /** The last line of a formula that begins in line `n` with `rest`; undefined when it is a text.
   * `said`: words follow it there. */
  const formula = (n: number, rest: string) => {
    if (!rest.startsWith("\\[")) return undefined;
    const last = solved[n] as number;
    const alone = rest.trim() === "\\[";
    if (last === lines.length || (!alone && last > (empty[n] as number))) return undefined;
    if (/\\\][.,;]?\s*$/.test((lines[last] as string).slice(-20))) return { last };
    // its lines are no blocks of their own, whatever they begin with
    const all = [rest, ...lines.slice(n + 1, Math.min(last, n + 1000) + 1)].join("\n");
    if (last <= (empty[n] as number) && solvedAt(all, 0) > 0) return { last, said: true };
    return alone ? { last } : undefined;
  };

  /** `text`, which the document writes as `source`. */
  const words = (
    text: string,
    options: { start?: boolean; cell?: boolean; heading?: boolean } = {},
    source = text,
  ) => {
    const marked = new Marked();
    inline(marked, text, refs);
    const { piece } = marked;
    if (!hasWords(piece.text)) {
      chunks.push(source);
      return;
    }
    if (under && !options.heading) piece.under = under;
    chunks.push({
      piece,
      source,
      written: (its) =>
        marked.written(its.trim(), (w, first) =>
          escaped(w, { ...options, start: !!options.start && first }),
        ),
    });
  };
  /** A line as it is. */
  const keep = (i: number) => chunks.push((lines[i] as string) + (i < lines.length - 1 ? eol : ""));
  const end = (i: number) => {
    if (i < lines.length - 1) chunks.push(eol);
  };

  let i = 0;
  if (lines[0]?.trimEnd() === "---") {
    const last = lines.findIndex((line, n) => n > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
    for (; last > 0 && i <= last; i++) {
      const its = TITLES.exec(lines[i] as string);
      const said = withoutTail(its?.[2] ?? "");
      const value = its && scalar(said);
      if (!value) {
        keep(i);
        continue;
      }
      chunks.push(its[1] as string, {
        piece: { text: value.text },
        source: said,
        written: (text) => value.written(text.replace(/\s+/g, " ").trim()),
      });
      const tail = (its[2] as string).slice(said.length);
      if (tail) chunks.push(tail);
      end(i);
    }
  }

  let inList = false;
  let blank = true;
  while (i < lines.length) {
    const line = lines[i] as string;
    const { head, rest, item } = headOf(line);
    if (!rest || RULE.test(line)) {
      keep(i++);
      blank = true;
      continue;
    }
    if (item) inList = true;
    else if (!/^\s/.test(line) && blank) inList = false;
    const fence = /^(`{3,}|~{3,})/.exec(rest)?.[0];
    if (fence) {
      keep(i++);
      while (i < lines.length) {
        const its = (lines[i] as string).replace(/^[\s>]+/, "");
        keep(i++);
        if (its.startsWith(fence) && !its.replaceAll(fence[0] as string, "").trim()) break;
      }
      blank = true;
      continue;
    }
    const closed = CLOSED.find(([first]) => first.test(rest));
    if (closed) {
      let from = rest.slice(2);
      while (!closed[1].test(from) && i < lines.length - 1) {
        keep(i++);
        from = lines[i] as string;
      }
      keep(i++);
      continue;
    }
    const solution = formula(i, rest);
    if (solution && !solution.said) {
      while (i <= solution.last) keep(i++);
      continue;
    }
    // code by its indent: in a list an indent is the list's
    if (blank && !inList && !head.includes(">") && /^(?: {4}|\t)/.test(line)) {
      keep(i++);
      continue;
    }
    if (
      /^<[^<>]*>$/.test(rest) ||
      DEFINED.test(rest) ||
      rest.startsWith(":::") ||
      /^(?:import|export) .*from /.test(line)
    ) {
      keep(i++);
      continue;
    }
    const next = lines[i + 1] ?? "";
    if (rest.includes("|") && next.includes("|") && isRow(next.replace(/^[\s>]+/, ""))) {
      for (let n = 0; i < lines.length; n++) {
        const row = lines[i] as string;
        const its = headOf(row);
        if (!its.rest.includes("|")) break;
        if (n === 1) {
          keep(i++);
          continue;
        }
        chunks.push(its.head);
        for (const { before, text } of cellsOf(its.rest)) {
          chunks.push(before);
          if (text) words(text, { cell: true });
        }
        end(i++);
      }
      blank = false;
      continue;
    }
    const heading = /^#{1,6}[ \t]+/.exec(rest)?.[0];
    if (heading) {
      const its = rest.slice(heading.length);
      const tail = tailOf(its);
      const text = its.slice(0, its.length - tail.length);
      chunks.push(head + heading);
      words(text, { heading: true });
      if (tail) chunks.push(tail);
      end(i++);
      under = text.slice(0, 200);
      blank = true;
      continue;
    }
    // a paragraph: its lines up to what begins another block
    const note = NOTE.exec(rest)?.[0] ?? "";
    /** Its lines but the last, which shows how it breaks. */
    let before = "";
    let latest = rest.slice(note.length);
    let raw = latest;
    chunks.push(head + note);
    const join = (its: { head: string; rest: string }) => {
      const hard = breakOf(latest);
      before += hard
        ? `${latest.slice(0, -hard.length)}${BREAK}${hard}${eol}${its.head}${BREAK}`
        : `${latest.trimEnd()} `;
      latest = its.rest;
      raw += eol + its.head + its.rest;
      i++;
    };
    while (i < lines.length - 1) {
      const line = lines[i + 1] as string;
      if (solution && i < solution.last) {
        join(quoted(line, head.split(">").length - 1));
        continue;
      }
      const its = headOf(line);
      if (!its.rest || its.item || RULE.test(line) || /^(?:=+|-+)[ \t]*$/.test(its.rest)) break;
      if (/^(?:`{3}|~{3}|#{1,6}[ \t]|:::|\$\$|<!--)/.test(its.rest)) break;
      if ([BLOCK, NOTE, DEFINED].some((starts) => starts.test(its.rest))) break;
      if (its.rest.includes("|") && isRow((lines[i + 2] ?? "").replace(/^[\s>]+/, ""))) break;
      if (head.includes(">") !== its.head.includes(">") && its.head.includes(">")) break;
      join(its);
    }
    const text = before + latest;
    const tail = text.slice(withoutTail(text).length);
    const first = chunks.length;
    words(
      text.slice(0, text.length - tail.length),
      { start: true },
      raw.slice(0, raw.length - tail.length),
    );
    if (tail) chunks.push(tail);
    const below = lines[i + 1];
    if (below !== undefined && /^[ \t]*(?:=+|-+)[ \t]*$/.test(below)) {
      const its = chunks[first];
      under = typeof its === "object" ? its.source.slice(0, 200) : "";
      if (typeof its === "object") delete its.piece.under;
      end(i++);
      keep(i++);
    } else end(i++);
    blank = false;
  }

  const pieces = chunks.flatMap((its) => (typeof its === "string" ? [] : [its.piece]));
  return {
    pieces,
    write(texts) {
      let n = 0;
      return chunks
        .map((its) => {
          if (typeof its === "string") return its;
          const text = texts[n++];
          return text === undefined ? its.source : its.written(text);
        })
        .join("");
    },
  };
}

/** A value of YAML on one line, and how another is written in its place. */
function scalar(source: string): { text: string; written: (text: string) => string } | undefined {
  const quoted = (text: string) => JSON.stringify(text);
  if (source.startsWith('"')) {
    try {
      const text: unknown = JSON.parse(source);
      if (typeof text === "string" && hasWords(text)) return { text, written: quoted };
    } catch {}
    return undefined;
  }
  const single = /^'((?:[^']|'')*)'$/.exec(source);
  if (single) {
    const text = (single[1] as string).replaceAll("''", "'");
    return { text, written: (its) => `'${its.replaceAll("'", "''")}'` };
  }
  if (/^[|>&*!?%@`[\]{},#'"-]|: | #/.test(source) || !hasWords(source)) return undefined;
  const safe = /^[\p{L}][^:#]*$/u;
  const word = /^(?:true|false|yes|no|on|off|null)$/i;
  return {
    text: source,
    written: (its) => (safe.test(its) && !word.test(its) ? its : quoted(its)),
  };
}
