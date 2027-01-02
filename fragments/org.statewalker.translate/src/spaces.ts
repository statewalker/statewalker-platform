// The spaces round words, found from their ends: an expression that looks for the last ones begins
// anew at each space of a text, and takes minutes where there are many.

/** Without the spaces and tabs at its end. */
export function withoutTail(text: string): string {
  let end = text.length;
  while (end && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
  return text.slice(0, end);
}

/** What stands before the first and after the last word. */
export function around(text: string): { before: string; after: string } {
  const before = text.slice(0, text.length - text.trimStart().length);
  return { before, after: before === text ? "" : text.slice(text.trimEnd().length) };
}

/** Lines as one. */
export const inOneLine = (text: string) =>
  text.includes("\n")
    ? text
        .split("\n")
        .map((line, i, { length }) =>
          i ? (i < length - 1 ? line.trim() : line.trimStart()) : line.trimEnd(),
        )
        .filter((line, i, { length }) => line || !i || i === length - 1)
        .join(" ")
    : text;
