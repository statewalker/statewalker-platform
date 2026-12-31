// The symbols of a file of code: where each function, class, type… at its top level starts, so that
// a section of the document is one of them (statewalker/statewalker-root#1199). It parses no
// language: a declaration begins at the start of a line, outside strings, comments and brackets,
// and says what it is in its first words. What it does not know stays with what comes before it.

/** A symbol: its name, and its lines (from 0, the last not in it), its comment and decorators too. */
export interface CodeSymbol {
  name: string;
  start: number;
  end: number;
}

const SCRIPT = /^[cm]?[jt]sx?$/;
const C_LIKE = /^(?:c|h|cc|cpp|cxx|hh|hpp|hxx|ino|m|mm|java|cs|dart)$/;
const OTHERS =
  /^(?:py|pyi|go|rs|kt|kts|swift|scala|php|rb|lua|sh|bash|zsh|ex|exs|jl|r|sql|graphql|gql|proto|zig|vue|svelte)$/;
/** Whether files with this extension are code whose symbols are looked for. */
export const isCode = (extension: string) =>
  SCRIPT.test(extension) || C_LIKE.test(extension) || OTHERS.test(extension);

/** Words before the one that says what is declared. */
const BEFORE = new Set(
  "export default declare async abstract public private protected internal static final sealed open pub override virtual partial readonly inline extern unsafe data suspend local typedef create or replace if not exists temporary case indirect fileprivate noinline template friend constexpr".split(
    " ",
  ),
);
/** Words that say it, before its name. */
const KINDS = new Set(
  "function class interface type enum namespace module const let var def defp defmodule func fn struct trait impl union record object protocol extension fun mod macro table view procedure trigger message service rpc input scalar mixin typealias actor".split(
    " ",
  ),
);
/** Of a statement, never a function's name. */
const STATEMENTS = new Set(
  "if for while switch return catch do else try with match when elif except assert print await yield throw new delete typeof case import from export package using include require".split(
    " ",
  ),
);
const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
/** The longest beginning of a line looked at. */
const HEAD = 400;

/** The name of what a line declares; undefined for another line. */
export function declaredBy(whole: string, extension: string): string | undefined {
  const line = whole.slice(0, HEAD);
  let at = 0;
  const word = () => {
    while (line[at] === " " || line[at] === "\t") at++;
    WORD.lastIndex = at;
    const found = WORD.exec(line)?.[0];
    if (found) at += found.length;
    return found;
  };
  let first = true;
  for (let next = word(); next; next = word(), first = false) {
    const lower = extension === "sql" ? next.toLowerCase() : next;
    if (BEFORE.has(lower)) {
      // a value: export default defineFragment(…), async () => …
      if (
        lower === "default" &&
        !/^\s+(?:abstract|class|(?:async\s+)?function|interface|enum)\b/.test(line.slice(at))
      )
        return "default";
      // pub(crate) fn
      const group = /^\([^()]{0,40}\)/.exec(line.slice(at));
      if (group) at += group[0].length;
      continue;
    }
    if (!KINDS.has(lower)) break;
    // const enum, enum class, const async fn
    const from = at;
    const known = (w: string | undefined) => {
      const small = extension === "sql" ? w?.toLowerCase() : w;
      return !!small && (KINDS.has(small) || BEFORE.has(small));
    };
    let second = word();
    if (known(second)) {
      // the last of them, where no name follows
      let name = second;
      for (; known(second); second = word()) name = second;
      return second ?? name;
    }
    at = from;
    // function* name, func (r *Repo) name, impl<T> Name, extern "C" fn, const { a, b } = …
    const rest = line
      .slice(at)
      .replace(/^\s*\*?\s*(?:\([^()]{0,200}\)\s*)?(?:<[^<>]{0,200}>\s*)?/, "");
    const name = /^["'`]?([\p{L}_$][\p{L}\p{N}_$]*(?:[.:]+[\p{L}_$][\p{L}\p{N}_$]*)*)/u.exec(
      rest,
    )?.[1];
    if (name) return name;
    const inside = /^\s*[{[]\s*([\p{L}_$][\p{L}\p{N}_$]*)/u.exec(rest)?.[1];
    return inside ?? (next === "function" || next === "class" ? "default" : undefined);
  }
  // `int main(void) {`, `static char *name(…)`: a name before its parameters, and no call
  if (C_LIKE.test(extension) || /^(?:sh|bash|zsh)$/.test(extension)) {
    if (/[;=]\s*$/.test(line.trimEnd()) || (first && !/^\s*\(\s*\)|[({]\s*$/.test(line))) {
      if (!first || !/^[\w:~*&<>, \t]+\([^;]*$/.test(line)) return undefined;
    }
    const call = /([\p{L}_~][\p{L}\p{N}_:~]*)\s*\(/u.exec(line);
    const name = call?.[1];
    if (!name || STATEMENTS.has(name) || /^\s*#/.test(line)) return undefined;
    const shell = /^(?:sh|bash|zsh)$/.test(extension);
    if (shell ? call.index > 0 || !/^\s*\)/.test(line.slice(call[0].length)) : call.index === 0)
      return undefined;
    return name;
  }
  return undefined;
}

/** Whether a line belongs to the declaration after it: a comment, a decorator, an attribute. */
const LEADS =
  /^\s*(?:\/\/|\/?\*|#(?!\s*(?:include|define|if|endif|import|pragma)\b)|@|\[|--|"""|'''|;;)/;

/** The characters read again for regular expressions that were none, of a small file. */
const VAIN = 100_000;

/** For each line of a script, whether it starts outside every bracket, string, template and comment.
 * Undefined when its brackets do not close: a regular expression was read as something else. */
function outside(text: string): boolean[] | undefined {
  const starts = [true];
  const open: string[] = [];
  /** The last character that means something: it tells a regular expression from a division. */
  let last = "";
  let word = "";
  let vain = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === "\n") {
      starts.push(open.length === 0);
      continue;
    }
    if (c === " " || c === "\t") continue;
    if (open.at(-1) === "`") {
      if (c === "\\") i++;
      else if (c === "`") {
        open.pop();
        last = "`";
        word = "";
      } else if (c === "$" && text[i + 1] === "{") {
        open.push("{");
        i++;
        last = "{";
      }
      // a line that ends right after a "\" starts in the template all the same
      if (c === "\\" && text[i] === "\n") starts.push(false);
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      i = (end < 0 ? text.length : end) - 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      for (; i < stop - 1; i++) if (text[i] === "\n") starts.push(false);
      if (text[i] === "\n") starts.push(false);
      continue;
    }
    if (c === '"' || c === "'") {
      // a string, or an apostrophe in the text of JSX: it ends with its line at most
      for (i++; i < text.length && text[i] !== c && text[i] !== "\n"; i++)
        if (text[i] === "\\" && text[i + 1] !== "\n") i++;
      if (text[i] === "\n") i--;
      last = c;
      word = "";
      continue;
    }
    if (
      c === "/" &&
      (/[=(,:;!&|?{}[+\-*%~^<>]/.test(last) ||
        !last ||
        /^(?:return|typeof|case|in|of|do|else|void|delete|throw|new|await|yield)$/.test(word))
    ) {
      let set = false;
      let end = i + 1;
      for (; end < text.length && text[end] !== "\n"; end++) {
        if (text[end] === "\\") end++;
        else if (text[end] === "[") set = true;
        else if (text[end] === "]") set = false;
        else if (text[end] === "/" && !set) break;
      }
      // one that does not end on its line is a division, or JSX: </a>
      if (text[end] === "/" && last !== "<") i = end;
      else {
        // no code has so many of them: its lines are not worth the time
        vain += end - i;
        if (vain > VAIN + 8 * text.length) return undefined;
      }
      last = "/";
      word = "";
      continue;
    }
    if (c === "`" || c === "(" || c === "[" || c === "{") open.push(c);
    else if (c === ")" || c === "]" || c === "}") {
      if (!open.length) return undefined;
      open.pop();
    }
    word = /[\w$]/.test(c) ? (/[\w$]/.test(text[i - 1] ?? "") ? word + c : c) : "";
    last = c;
  }
  return open.length ? undefined : starts;
}

/** The symbols at the top level of a file, in its order, one after another: what stands between two
 * belongs to the first. Overloads of a name are one. */
export function symbolsOf(lines: readonly string[], extension: string): CodeSymbol[] {
  const free = SCRIPT.test(extension) ? outside(lines.join("\n")) : undefined;
  const found: CodeSymbol[] = [];
  lines.forEach((line, i) => {
    if (!/^[^\s})\]]/.test(line) || (free && !free[i])) return;
    const name = LEADS.test(line) ? undefined : declaredBy(line, extension);
    if (name === undefined) return;
    let start = i;
    while (start > 0 && LEADS.test(lines[start - 1] as string)) start--;
    // a comment's lines belong to one symbol only
    const before = found.at(-1);
    if (before?.name === name) return;
    if (before) before.end = start;
    found.push({ name, start, end: lines.length });
  });
  return found;
}
