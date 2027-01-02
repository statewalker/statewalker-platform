// The rich-text editor's texts: those of the interface language come from the runtime with the
// editor (src/texts.ts), the English is inline at each use. One table for the page: every editor
// on it speaks the same language.

let texts: Readonly<Record<string, string>> = {};

/** Takes the texts as the editor's component gives them; whether they are others than before. */
export function setTexts(json: string | undefined): boolean {
  const next = JSON.parse(json || "{}") as Record<string, string>;
  if (JSON.stringify(next) === JSON.stringify(texts)) return false;
  texts = next;
  return true;
}

export const t = (key: string, values: Record<string, unknown>, english: string) =>
  (texts[key] ?? english).replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
