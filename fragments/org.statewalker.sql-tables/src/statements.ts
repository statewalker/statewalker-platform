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
  const token = new RegExp(TOKEN);
  for (let m = token.exec(text); m; m = token.exec(text)) {
    const [word, name] = m;
    if (word === "/*") token.lastIndex = commentEnd(text, m.index);
    else if (word === ";") end(m.index);
    else if (word.trim() && !word.startsWith("--")) {
      if (start < 0) start = m.index;
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
      // a text between two `$tag$`
      if (/^\$.*\$$/.test(word)) {
        const close = text.indexOf(word, token.lastIndex);
        token.lastIndex = close < 0 ? text.length : close + word.length;
      }
    }
  }
  end(text.length);
  return all;
}
