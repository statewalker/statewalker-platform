// The YAML properties at the top of a note as lines to edit: each line's key, and its value as a
// text, a check box or a list. An edit writes its own line again and leaves every other as it is.
// What is more than that (a nested map, a text over several lines, a value with a comment) is one
// entry whose YAML is edited as text; YAML that has no such lines at all is no properties here,
// and the editor shows it as text.

/** One item of a list: its text, and its YAML as the file has it. */
export interface Item {
  text: string;
  raw: string;
}

export type Value =
  | { kind: "text"; text: string; quote: "" | '"' | "'" }
  | { kind: "check"; on: boolean }
  | { kind: "list"; items: Item[]; block?: string }
  | { kind: "yaml"; yaml: string };

export interface Entry {
  /** Its lines in the file, without the last line's end. */
  source: string;
  /** Absent for a comment or an empty line. */
  key?: string;
  /** The key as the file spells it, with what follows the colon. */
  head?: string;
  value?: Value;
}

const KEY =
  /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#\-?:,[\]{}&*!|>%@`][^:#]*?)[ \t]*:(?=[ \t]|$)/;
const PLAIN_START = /^(?:[-?:](?=\s|$)|[,[\]{}#&*!|>'"%@`])/;

/** A scalar of one line as text; undefined when it is more than a text. */
function scalar(raw: string): { text: string; quote: "" | '"' | "'" } | undefined {
  if (/^"(?:[^"\\]|\\.)*"$/.test(raw)) {
    try {
      return { text: JSON.parse(raw) as string, quote: '"' };
    } catch {
      return undefined; // an escape only YAML has
    }
  }
  if (/^'(?:[^']|'')*'$/.test(raw))
    return { text: raw.slice(1, -1).replace(/''/g, "'"), quote: "'" };
  return raw === "" || isPlain(raw) ? { text: raw, quote: "" } : undefined;
}

/** Whether a text can stand in YAML without quotes. */
const isPlain = (text: string, inList = false) =>
  text !== "" &&
  text === text.trim() &&
  !PLAIN_START.test(text) &&
  !/\n|:\s|\s#|:$/.test(text) &&
  !(inList && /[,[\]{}]/.test(text));

const quoted = (text: string, quote: "" | '"' | "'", inList = false) => {
  if (quote === "'" && !text.includes("\n")) return `'${text.replace(/'/g, "''")}'`;
  if (quote === '"') return JSON.stringify(text);
  if (text === "" && !inList) return "";
  // a text that says true is not the check box
  return isPlain(text, inList) && !/^(true|false)$/.test(text) ? text : JSON.stringify(text);
};

/** The items of `[a, "b, c"]`; undefined when one is more than a text. */
function flow(raw: string): Item[] | undefined {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const parts = inner.match(/(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'])+/g) ?? [];
  if (parts.join(",") !== inner) return undefined;
  const items: Item[] = [];
  for (const part of parts) {
    const text = part.trim();
    const read = /^["']/.test(text) || isPlain(text, true) ? scalar(text) : undefined;
    if (!read) return undefined;
    items.push({ text: read.text, raw: text });
  }
  return items;
}

function readValue(rest: string, more: readonly string[]): Value {
  const raw = rest.trim();
  if (!more.length) {
    if (raw === "true" || raw === "false") return { kind: "check", on: raw === "true" };
    if (/^\[.*\]$/.test(raw)) {
      const items = flow(raw);
      if (items) return { kind: "list", items };
    }
    const text = scalar(raw);
    if (text) return { kind: "text", ...text };
  } else if (!raw) {
    const items = more.map((line) => /^([ \t]*-[ \t]+)(\S.*?)[ \t]*$/.exec(line));
    const block = items[0]?.[1];
    const read = items.map((m) => {
      const item = m && m[1] === block && m[2] !== undefined ? scalar(m[2]) : undefined;
      // `- a: b` is a map, `- [a]` a list
      return item && m?.[2] ? { text: item.text, raw: m[2] } : undefined;
    });
    if (block && read.every((item) => item !== undefined))
      return { kind: "list", items: read as Item[], block };
  }
  return { kind: "yaml", yaml: [rest.trimStart(), ...more].join("\n") };
}

/** The entries of a front matter with its `---` lines; undefined when it is no list of keys. */
export function readProperties(markdown: string): Entry[] | undefined {
  const lines = markdown.split("\n");
  if (lines.length < 2) return undefined;
  const entries: Entry[] = [];
  const keys = new Set<string>();
  for (let i = 1; i < lines.length - 1; i++) {
    const line = lines[i] as string;
    if (/^\s*(#|$)/.test(line)) {
      entries.push({ source: line });
      continue;
    }
    const spelled = KEY.exec(line);
    const key = spelled && scalar(spelled[1] as string)?.text;
    if (!spelled || key === undefined || key === null || keys.has(key)) return undefined;
    keys.add(key);
    const more: string[] = [];
    // its value goes on in the lines further in, and in a list's items under the key itself, the
    // empty lines between them included
    for (let next = i + 1; next < lines.length - 1; next++) {
      const further = lines[next] as string;
      if (!further.trim()) continue;
      if (!/^(?:[ \t]|-(?:[ \t]|$))/.test(further)) break;
      more.push(...lines.slice(i + 1, next + 1));
      i = next;
    }
    entries.push({
      source: [line, ...more].join("\n"),
      key,
      head: spelled[0],
      value: readValue(line.slice(spelled[0].length), more),
    });
  }
  return entries;
}

function sourceOf(head: string, value: Value): string {
  switch (value.kind) {
    case "check":
      return `${head} ${value.on}`;
    case "text":
      return `${head} ${quoted(value.text, value.quote)}`.trimEnd();
    case "yaml":
      return `${head}${value.yaml.startsWith("\n") ? "" : " "}${value.yaml}`.trimEnd();
    case "list":
      return value.block && value.items.length
        ? [head, ...value.items.map((item) => value.block + item.raw)].join("\n")
        : `${head} [${value.items.map((item) => item.raw).join(", ")}]`;
  }
}

/** An entry with another value: only its own lines are written anew. */
export const withValue = (entry: Entry, value: Value): Entry => ({
  ...entry,
  value,
  source: sourceOf(entry.head ?? "", value),
});

/** A new item of a list, spelled for the list it goes to. */
export const itemOf = (text: string): Item => ({ text, raw: quoted(text, "", true) });

/** A new property: a list for the names that hold several, an empty text for the others. */
export function newProperty(key: string): Entry {
  const head = `${isPlain(key) && !key.includes(":") && !key.includes("#") ? key : JSON.stringify(key)}:`;
  const value: Value = /^(tags|aliases|cssclasses)$/.test(key)
    ? { kind: "list", items: [] }
    : { kind: "text", text: "", quote: "" };
  return { key, head, value, source: sourceOf(head, value) };
}

/** The front matter of `entries`, or nothing without any. */
export const writeProperties = (entries: readonly Entry[]): string =>
  entries.length ? ["---", ...entries.map((entry) => entry.source), "---"].join("\n") : "";
