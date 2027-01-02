// SQL text as DuckDB parts it: the statements of a file, and the `$name`s that one of them uses. What
// stands in a text, a quoted name or a comment is neither.

/** What is read as one: comments (which nest), texts, quoted names, words, `$name`. */
const TOKEN =
  /--[^\n]*|\/\*|[eE]'(?:[^'\\]|\\[\s\S]|'')*'?|'(?:[^']|'')*'?|"(?:[^"]|"")*"?|[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*|\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$|\$([A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)|\d[\w.]*|\s+|[\s\S]/g;

export interface Statement {
  sql: string;
  /** Where it stands in the text: its first character, and the one after its last. */
  from: number;
  to: number;
  /** Where what belongs to it begins: the comments above it, from a line of their own. */
  lead: number;
  /** The line it starts on, from 1. */
  line: number;
  /** The names it uses as `$name`, each once, as they are first written. */
  names: string[];
}

/** Where the comment that opens at `from` ends. */
function commentEnd(text: string, from: number): number {
  const mark = /\/\*|\*\//g;
  mark.lastIndex = from;
  for (let depth = 0, m = mark.exec(text); m; m = mark.exec(text)) {
    depth += m[0] === "/*" ? 1 : -1;
    if (!depth) return mark.lastIndex;
  }
  return text.length;
}

/** What stands in `text` from its start to its end, with its place: a comment or a text is read whole. */
function* wordsOf(
  text: string,
): Generator<{ word: string; name?: string | undefined; at: number; end: number }> {
  const token = new RegExp(TOKEN);
  for (let m = token.exec(text); m; m = token.exec(text)) {
    const [word, name] = m;
    let end = token.lastIndex;
    if (word === "/*") end = commentEnd(text, m.index);
    // a text between two `$tag$`
    else if (/^\$.*\$$/.test(word)) {
      const close = text.indexOf(word, end);
      end = close < 0 ? text.length : close + word.length;
    }
    token.lastIndex = end;
    yield { word, name, at: m.index, end };
  }
}

/** `sql` with each `$name` written as `as` says for its name; those it says nothing for stay. */
export function withNames(sql: string, as: (name: string) => string | undefined): string {
  let out = "";
  let from = 0;
  for (const { word, name, at } of wordsOf(sql)) {
    const other = name && as(name);
    if (!other) continue;
    out += sql.slice(from, at) + other;
    from = at + word.length;
  }
  return out + sql.slice(from);
}

/** The statements of `text`, without the `;` between them, the comments around them and what is
 * comment alone. */
export function statementsOf(text: string): Statement[] {
  const all: Statement[] = [];
  let start = -1;
  let to = 0;
  let lead = -1;
  /** Where the last `;` stands; what follows it on its line belongs to the statement before it. */
  let ended = -1;
  let names = new Map<string, string>();
  const end = () => {
    if (start >= 0)
      all.push({
        sql: text.slice(start, to),
        from: start,
        to,
        lead: lead < 0 ? start : lead,
        line: text.slice(0, start).split("\n").length,
        names: [...names.values()],
      });
    start = -1;
    lead = -1;
    names = new Map();
  };
  for (const { word, name, at, end: after } of wordsOf(text)) {
    if (word === ";") {
      end();
      ended = at;
    } else if (word === "/*" || word.startsWith("--")) {
      if (start < 0 && lead < 0 && (ended < 0 || text.slice(ended, at).includes("\n"))) lead = at;
    } else if (word.trim()) {
      if (start < 0) start = at;
      to = after;
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
  }
  end();
  return all;
}

/** The statement a cursor at `at` belongs to: the one it stands in, or whose comments above it; in
 * the gap after a statement that one, where a cursor is left once it is written. As Duck-UI does,
 * https://github.com/caioricciuti/duck-ui (MIT), but for the comments. */
export const statementAt = (all: readonly Statement[], at: number): Statement | undefined =>
  all.findLast((s) => s.lead <= at) ?? all[0];

/** DuckDB's message on a statement that starts on the line `from` of its text, with that text's
 * lines; the mark under DuckDB's copy of the line stays in its place. */
export const inText = (message: string, from: number): string =>
  message.replace(/\bLINE (\d+):(.*\n)?( *\^)?/g, (_, line, copy = "", mark) => {
    const now = String(Number(line) + from - 1);
    return `LINE ${now}:${copy}${mark ? " ".repeat(now.length - line.length) + mark : ""}`;
  });
