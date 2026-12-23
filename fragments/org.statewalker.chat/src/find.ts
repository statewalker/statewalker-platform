// Finding a chat by what was said in it: the letters as people type them, whatever their case and
// accents ("ines" finds "Inès"), and the passage around what matched, on one line.

const BEFORE = 30;
const AFTER = 90;

/** `text` without case or accents, and where each of its characters was in `text`. */
export function plain(text: string): { text: string; at: number[] } {
  let out = "";
  const at: number[] = [];
  let i = 0;
  for (const char of text) {
    const bare = char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    out += bare;
    for (let n = 0; n < bare.length; n++) at.push(i);
    i += char.length;
  }
  return { text: out, at };
}

/** The passage of `text` that holds `query`, or undefined. */
export function passageOf(text: string, query: string): string | undefined {
  const wanted = plain(query.replace(/\s+/g, " ").trim()).text;
  if (!wanted) return undefined;
  const line = text.replace(/\s+/g, " ").trim();
  const { text: bare, at } = plain(line);
  const found = bare.indexOf(wanted);
  if (found < 0) return undefined;
  const from = at[found] ?? 0;
  // cut between words where there is one near
  let start = Math.max(0, from - BEFORE);
  if (start > 0) {
    const space = line.indexOf(" ", start);
    if (space >= 0 && space < from) start = space + 1;
  }
  let end = Math.min(line.length, from + AFTER);
  if (end < line.length) {
    const space = line.lastIndexOf(" ", end);
    const last = at[found + wanted.length - 1] ?? from;
    if (space > last) end = space;
  }
  return `${start > 0 ? "…" : ""}${line.slice(start, end)}${end < line.length ? "…" : ""}`;
}
