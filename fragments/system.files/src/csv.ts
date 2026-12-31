// A CSV or TSV file read as rows: every value the text it is in the file.

/** The file's text: UTF-8 or UTF-16 by its mark, else UTF-8, else Windows-1252 (Excel's own CSV). */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * The separator: the candidate found most often in the first line, outside quotes. Commas that all
 * stand between digits, on a line with another candidate, are decimal marks ("1,5;2,5").
 */
export function separatorOf(text: string): string {
  const counts = new Map([",", ";", "\t", "|"].map((c) => [c, 0]));
  let quoted = false;
  let decimal = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "\n" || c === "\r")) break;
    else if (!quoted && counts.has(c)) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
      if (c === ",") decimal &&= /^\d,\d$/.test(text.slice(Math.max(0, i - 1), i + 2));
    }
  }
  if (decimal && [";", "\t", "|"].some((c) => counts.get(c))) counts.delete(",");
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** The rows of a CSV text (RFC 4180: quoted fields, doubled quotes, line breaks in quotes), parted by
 * `separator`, or by what its first line is. */
export function parseCsv(text: string, separator = separatorOf(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < text.length) {
    let value = "";
    if (text[i] === '"') {
      for (i++; i < text.length; i++) {
        const end = text.indexOf('"', i);
        value += text.slice(i, end < 0 ? text.length : end);
        i = end < 0 ? text.length : end + 1;
        if (text[i] !== '"') break;
        value += '"';
      }
    }
    const start = i;
    while (i < text.length && text[i] !== separator && text[i] !== "\n" && text[i] !== "\r") i++;
    row.push(value + text.slice(start, i));
    if (text[i] === separator) {
      i++;
      if (i < text.length) continue;
      row.push("");
    } else if (text[i] === "\r" && text[i + 1] === "\n") i += 2;
    else i++;
    rows.push(row);
    row = [];
  }
  return rows;
}
