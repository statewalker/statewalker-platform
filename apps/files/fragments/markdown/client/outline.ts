// The headings of a Markdown document, for the outline view. Pure (tested in Node).

/** A heading: its level (1 to 6), its text without inline markup, and its 0-based line. */
export interface OutlineItem {
  readonly level: number;
  readonly text: string;
  readonly line: number;
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The headings of `text`, in order: ATX (`# x`) and setext (`x` underlined with `===` or `---`),
 * skipping fenced code. Links, emphasis and code spans are reduced to their text.
 */
export function parseOutline(text: string): OutlineItem[] {
  const lines = text.split(/\r?\n/);
  const items: OutlineItem[] = [];
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fenceMatch = FENCE.exec(line);
    if (fence) {
      const marker = fenceMatch?.[1];
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
      continue;
    }
    if (fenceMatch?.[1]) {
      fence = fenceMatch[1];
      continue;
    }
    const atx = ATX.exec(line);
    if (atx?.[1]) {
      items.push({ level: atx[1].length, text: plain(atx[2] ?? ""), line: i });
      continue;
    }
    const next = lines[i + 1];
    const setext = next === undefined ? null : SETEXT.exec(next);
    if (setext?.[1] && isParagraphLine(line)) {
      items.push({ level: setext[1][0] === "=" ? 1 : 2, text: plain(line.trim()), line: i });
      i++;
    }
  }
  return items;
}

function isParagraphLine(line: string): boolean {
  return line.trim() !== "" && !/^ {4}/.test(line) && !/^ {0,3}([-*+>]|\d+[.)])[ \t]/.test(line);
}

function plain(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|~~|`)(.+?)\1/g, "$2")
    .trim();
}

/** The heading the cursor is in: the last one at or above 0-based `line`, or -1. */
export function headingAt(items: readonly OutlineItem[], line: number): number {
  let found = -1;
  for (let i = 0; i < items.length; i++) {
    if ((items[i]?.line ?? Number.POSITIVE_INFINITY) <= line) found = i;
    else break;
  }
  return found;
}
