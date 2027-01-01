// SQL text as DuckDB parts it: the statements of a file, and the `$name`s that one of them uses. What
// stands in a text, a quoted name or a comment is neither.

/** What is read as one: comments (which nest), texts, quoted names, words, `$name`. */
const TOKEN =
  /--[^\n]*|\/\*|[eE]'(?:[^'\\]|\\[\s\S]|'')*'?|'(?:[^']|'')*'?|"(?:[^"]|"")*"?|[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*|\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$|\$([A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)|\d[\w.]*|\s+|[\s\S]/g;

export interface Statement {
  sql: string;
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
): Generator<{ word: string; name?: string | undefined; at: number }> {
  const token = new RegExp(TOKEN);
  for (let m = token.exec(text); m; m = token.exec(text)) {
    const [word, name] = m;
    if (word === "/*") token.lastIndex = commentEnd(text, m.index);
    // a text between two `$tag$`
    else if (/^\$.*\$$/.test(word)) {
      const close = text.indexOf(word, token.lastIndex);
      token.lastIndex = close < 0 ? text.length : close + word.length;
    }
    yield { word, name, at: m.index };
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

/** The statements of `text`, without the `;` between them and what is comment alone. */
export function statementsOf(text: string): Statement[] {
  const all: Statement[] = [];
  let start = -1;
  let names = new Map<string, string>();
  const end = (at: number) => {
    if (start >= 0)
      all.push({
        sql: text.slice(start, at).trimEnd(),
        line: text.slice(0, start).split("\n").length,
        names: [...names.values()],
      });
    start = -1;
    names = new Map();
  };
  for (const { word, name, at } of wordsOf(text)) {
    if (word === ";") end(at);
    else if (word.trim() && word !== "/*" && !word.startsWith("--")) {
      if (start < 0) start = at;
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
  }
  end(text.length);
  return all;
}
