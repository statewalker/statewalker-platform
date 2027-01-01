// The `${…}` expressions of a notebook's prose, taken out before Markdown reads it, so that
// `${x*2}` or ${html`<b>${x}</b>`} stay expressions. From cellb.dev's packages/notebooks
// (src/portable-text.ts, MIT).

/** Private-use characters: Markdown leaves them as text, and HTML escaping too. */
const OPEN = "\uE000";
const CLOSE = "\uE001";
export const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, "g");

/** The index just after the `}` that closes a JavaScript expression starting at `from`, or -1.
 * It knows strings, templates and comments, not regular expressions. */
function endOf(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === "`") {
      i = endOfString(text, i, c) - 1;
      if (i < 0) return -1;
    } else if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i);
      if (i < 0) return -1;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return -1;
      i = end + 1;
    } else if (c === "{") depth++;
    else if (c === "}" && depth-- === 0) return i + 1;
  }
  return -1;
}

/** The index just after the string or template that begins at `at`, or -1. */
function endOfString(text: string, at: number, quote: string): number {
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === quote) return i + 1;
    else if (quote !== "`" && text[i] === "\n") return -1;
    else if (quote === "`" && text[i] === "$" && text[i + 1] === "{") {
      i = endOf(text, i + 2) - 1;
      if (i < 0) return -1;
    }
  }
  return -1;
}

/** `text` between the marks of a template: its own marks there are text, those in its `${…}` code. */
export function inTemplate(text: string): string {
  let made = "";
  for (let i = 0; i < text.length; ) {
    const end = text.startsWith("${", i) ? endOf(text, i + 2) : -1;
    const next = end > 0 ? end : text[i] === "\\" ? i + 2 : i + 1;
    made += text[i] === "`" ? "\\`" : text.slice(i, next);
    i = next;
  }
  return made;
}

export interface Expression {
  source: string;
  /** Where it starts in the text. */
  offset: number;
  /** The line breaks that went with it. */
  breaks: number;
}

/** `markdown` with a placeholder for each `${…}`. Code keeps its own, `\${` is text, and one that
 * never closes too. */
export function takeExpressions(markdown: string): { text: string; expressions: Expression[] } {
  const expressions: Expression[] = [];
  let text = "";
  for (let i = 0; i < markdown.length; ) {
    let next = i + 1;
    if (markdown[i] === "\\") next = i + 2;
    else if (markdown[i] === "`" || markdown.startsWith("~~~", i)) {
      // code, inline or fenced: to the next run of as many backticks
      const ticks = /^(`+|~+)/.exec(markdown.slice(i))?.[0] ?? "`";
      next = i + ticks.length;
      for (let end = markdown.indexOf(ticks, next); end >= 0; ) {
        const run = /^(`+|~+)/.exec(markdown.slice(end))?.[0].length ?? 0;
        if (run === ticks.length) {
          next = end + run;
          break;
        }
        end = markdown.indexOf(ticks, end + run);
      }
    } else if (markdown[i] === "$" && markdown[i + 1] === "{") {
      const end = endOf(markdown, i + 2);
      if (end > 0) {
        const raw = markdown.slice(i + 2, end - 1);
        text += `${OPEN}${expressions.length}${CLOSE}`;
        expressions.push({
          source: raw.trim(),
          offset: i + 2 + (raw.length - raw.trimStart().length),
          breaks: raw.split("\n").length - 1,
        });
        i = end;
        continue;
      }
    }
    text += markdown.slice(i, next);
    i = next;
  }
  return { text, expressions };
}
