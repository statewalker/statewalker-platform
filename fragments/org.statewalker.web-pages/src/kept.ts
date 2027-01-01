// The Markdown file a page or a text is kept as: properties at its top (its title, its address, the
// date it was read), its title, its text. A mark of them all tells whether it was edited since.

/** What the properties of a kept page say. */
export interface Kept {
  address: string;
  title: string;
  /** The file's mark when it was written. */
  mark?: string;
  /** Its other properties, as they stand in it. */
  top: string;
  /** The text under the properties, its title first. */
  body: string;
}

export interface Properties {
  title: string;
  address?: string;
  author?: string;
  site?: string;
  published?: string;
  /** When the page was read, or the text kept (ISO 8601). */
  read?: string;
  added?: string;
}

const quoted = (value: string) => JSON.stringify(value);

/** A short mark of a text (FNV-1a, twice): the same for the same text. */
export function markOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0xcbf29ce4;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ (c + i), 0x01000193);
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}

/** The mark of a file: of its properties, but the mark itself, and of its text. */
const markOfFile = (top: string, body: string) => markOf(`${top}\n\n${body}`);

/** The heading `text` begins with, and what comes after it. */
export function headingAt(text: string): { title: string; rest: string } | undefined {
  // (by hand: an expression that looks for the end of the title takes minutes over many spaces)
  if (!/^#[ \t]/.test(text)) return undefined;
  const end = text.indexOf("\n");
  const line = end < 0 ? text : text.slice(0, end);
  let to = line.length;
  while (to > 1 && " \t#".includes(line.charAt(to - 1))) to--;
  const title = line.slice(1, to).trim();
  return title ? { title, rest: end < 0 ? "" : text.slice(end + 1) } : undefined;
}

/** A title on one line, with nothing Markdown reads. */
const headingOf = (title: string) => title.replace(/([\\`*_[\]<>#])/g, "\\$1");

/** The file of a text under `properties`. */
export function fileOf(properties: Properties, body: string): string {
  const text = `# ${headingOf(properties.title)}\n\n${body.trim()}`.trim();
  const lines = Object.entries(properties).flatMap(([name, value]) =>
    value === undefined
      ? []
      : [`${name}: ${name === "read" || name === "added" ? value : quoted(value)}`],
  );
  if (properties.address) lines.push(`mark: ${quoted(markOfFile(lines.join("\n"), text))}`);
  return `---\n${lines.join("\n")}\n---\n\n${text}\n`;
}

/** The properties at the top of `text`, one a line; undefined when there are none. */
function propertiesOf(
  text: string,
): { values: Map<string, string>; top: string; end: number } | undefined {
  const found = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!found) return undefined;
  const values = new Map<string, string>();
  const lines = (found[1] ?? "").split("\n");
  for (const line of lines) {
    const name = /^([\w-]+):/.exec(line)?.[1];
    if (!name) continue;
    const value = line.slice(name.length + 1).trim();
    let said = value;
    if (value.startsWith('"')) {
      try {
        said = String(JSON.parse(value));
      } catch {
        // written by hand: as it is
      }
    } else if (/^'.*'$/.test(value)) said = value.slice(1, -1).replaceAll("''", "'");
    values.set(name, said);
  }
  const top = lines.filter((line) => !line.startsWith("mark:")).join("\n");
  return { values, top, end: found[0].length };
}

/** The page a file was made from; undefined for any other file. */
export function keptOf(file: string): Kept | undefined {
  const text = file.replace(/\r\n?/g, "\n");
  const properties = propertiesOf(text);
  const address = properties?.values.get("address");
  if (!properties || !address || !/^https?:\/\//i.test(address)) return undefined;
  const mark = properties.values.get("mark");
  return {
    address,
    title: properties.values.get("title") ?? address,
    ...(mark ? { mark } : {}),
    top: properties.top,
    body: text.slice(properties.end).trim(),
  };
}

/** Whether a kept page is no longer as it was written: its text, or a property of it. */
export const isEdited = ({ mark, top, body }: Kept) => mark !== markOfFile(top, body);

/** The pieces of a text: its paragraphs, a block of code whole. */
function piecesOf(text: string): string[] {
  const out: string[] = [];
  let fence = "";
  let piece: string[] = [];
  const end = () => {
    if (piece.length) out.push(piece.join("\n"));
    piece = [];
  };
  for (const line of text.split("\n")) {
    const mark = /^\s*(`{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark.length >= fence.length) fence = "";
    } else if (mark) fence = mark;
    else if (!line.trim()) {
      end();
      continue;
    } else if (/^\s*([-*+]|\d+[.)])\s/.test(line)) end();
    piece.push(line);
  }
  end();
  return out;
}

/** The pieces `after` has and `before` had not, and those it has no longer; one that only moved
 * is in neither. */
export function changesOf(before: string, after: string): { added: string[]; removed: string[] } {
  const left = (pieces: string[], others: string[]) => {
    const count = new Map<string, number>();
    for (const piece of others) count.set(piece, (count.get(piece) ?? 0) + 1);
    return pieces.filter((piece) => {
      const n = count.get(piece) ?? 0;
      if (n) count.set(piece, n - 1);
      return !n;
    });
  };
  const [old, now] = [piecesOf(before), piecesOf(after)];
  return { added: left(now, old), removed: left(old, now) };
}

/** A file's name for a title: what no storage, link or citation takes is left out. */
export function nameFor(title: string): string {
  const name = title
    .normalize("NFC")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: no name holds them
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|#%[\]^]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  // whole characters, at most 80
  return (
    [...name]
      .slice(0, 80)
      .join("")
      .replace(/[. ]+$/, "") || "Untitled"
  );
}

/** The shortest line that tells a text was broken at a width, as mails and old files are. */
const WIDTH = 50;
/** What only Markdown writes: a heading, a fence, a table's rule, bold, a link. */
const MARKDOWN =
  /^ {0,3}(?:#{1,6}[ \t]|```|~~~|\|?[ \t]*:?-{2,}:?[ \t]*\|)|\*\*[^*\n]{1,200}\*\*|\]\([^)\s]/m;
/** A line that begins a block of its own in Markdown: an item, a quote, a rule, code set in. */
const BLOCK = /^(?: {4}|\t| {0,3}(?:[-*+>][ \t]|\d{1,9}[.)][ \t]|[-*_=]{3,}[ \t]*$))/;

/** A pasted text as Markdown that shows its lines as they were: a line break in a paragraph, which
 * Markdown reads as a space, is written as a break (two spaces). One that only broke a long line at a
 * width is a space, and a text that is Markdown stays as it is. */
export function withLines(text: string): string {
  if (MARKDOWN.test(text)) return text;
  return text
    .split(/(\n[ \t]*\n)/)
    .map((piece, at) => {
      if (at % 2) return piece;
      const lines = piece.split("\n").map((line) => line.trimEnd());
      const width = lines.reduce((most, line) => Math.max(most, line.length), 0);
      const wrapped = (line: string, next: string) =>
        width >= WIDTH &&
        line.length + 1 + (next.trimStart().split(/\s/, 1)[0] ?? "").length > width;
      return lines
        .map((line, i) => {
          const next = lines[i + 1];
          return !next || !line || BLOCK.test(next) || wrapped(line, next) ? line : `${line}  `;
        })
        .join("\n");
    })
    .join("");
}
