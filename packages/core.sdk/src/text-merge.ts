// Two people's changes of one text, put together (statewalker-platform#915): what each changed
// since the text both had, as edits of it, and the text with both. Pure text, no editor.

/** One change of a text: `insert` in place of what is from `from` to `to`. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

/** The most cells of the table that compares two texts; past it, by lines, then as one change. */
const CELLS = 4_000_000;

/** `edit` of `text` without the ends it leaves as they are. */
function trimmed(text: string, { from, to, insert }: TextEdit): TextEdit | undefined {
  let end = insert.length;
  let start = 0;
  while (from < to && start < end && text[from] === insert[start]) {
    from++;
    start++;
  }
  while (from < to && start < end && text[to - 1] === insert[end - 1]) {
    to--;
    end--;
  }
  // a pair of surrogates is one character: neither end cuts one
  if (start > 0 && start < insert.length && /[\uDC00-\uDFFF]/.test(insert[start] as string)) {
    from--;
    start--;
  } else if (start > 0 && from < to && /[\uDC00-\uDFFF]/.test(text[from] as string)) {
    from--;
    start--;
  }
  if (end < insert.length && /[\uDC00-\uDFFF]/.test(insert[end] as string)) {
    to++;
    end++;
  }
  return from === to && start === end ? undefined : { from, to, insert: insert.slice(start, end) };
}

/** What changes `a` into `b`, first to last, apart from each other: by words, by lines when the
 * changed part is large, else as one change. */
export function textEdits(a: string, b: string): TextEdit[] {
  const whole = trimmed(a, { from: 0, to: a.length, insert: b });
  if (!whole) return [];
  const { from, to, insert } = whole;
  if (from === to || !insert) return [whole];
  const old = a.slice(from, to);
  for (const parts of [/\w+|\s+|[^\w\s]/gu, /[^\n]*\n|[^\n]+/g]) {
    const x = old.match(parts) ?? [];
    const y = insert.match(parts) ?? [];
    if ((x.length + 1) * (y.length + 1) > CELLS) continue;
    return between(x, y)
      .map((e) => ({ ...e, from: e.from + from, to: e.to + from }))
      .flatMap((e) => trimmed(a, e) ?? [])
      .flatMap((e) => typedIn(a, e));
  }
  return [whole];
}

/** Letters only added to a place, or only taken from it, letter by letter: two people who type in one
 * word both keep their letters. */
function typedIn(a: string, edit: TextEdit): TextEdit[] {
  const x = [...a.slice(edit.from, edit.to)];
  const y = [...edit.insert];
  if (!x.length || !y.length || x.length * y.length > 100_000) return [edit];
  if (!within(x, y) && !within(y, x)) return [edit];
  return between(x, y).map((e) => ({ ...e, from: e.from + edit.from, to: e.to + edit.from }));
}

/** Whether the parts `x` are all in `y`, in their order. */
const within = (x: readonly string[], y: readonly string[]) => {
  let i = 0;
  for (const part of y) if (part === x[i]) i++;
  return i === x.length;
};

/** The edits that make the parts `y` of the parts `x`, by their longest common sequence. */
function between(x: readonly string[], y: readonly string[]): TextEdit[] {
  const width = y.length + 1;
  const common = new Uint32Array((x.length + 1) * width);
  const at = (i: number, j: number) => common[i * width + j] as number;
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      common[i * width + j] =
        x[i] === y[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const edits: TextEdit[] = [];
  let open: TextEdit | undefined;
  let pos = 0;
  for (let i = 0, j = 0; i < x.length || j < y.length; ) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      pos += (x[i] as string).length;
      i++;
      j++;
      open = undefined;
      continue;
    }
    if (!open) {
      open = { from: pos, to: pos, insert: "" };
      edits.push(open);
    }
    if (j >= y.length || (i < x.length && at(i + 1, j) >= at(i, j + 1))) {
      pos += (x[i++] as string).length;
      open.to = pos;
    } else open.insert += y[j++];
  }
  return edits;
}

/** `base` with what `mine` and `theirs` each changed in it. Changes of the same place are both
 * kept, theirs first (once, when they are the same, or one goes on with what the other begins):
 * nothing either typed is dropped. */
export function mergeTexts(base: string, mine: string, theirs: string): string {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  const a = textEdits(base, theirs);
  const b = textEdits(base, mine);
  let out = "";
  let pos = 0;
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const from = Math.min(a[i]?.from ?? base.length, b[j]?.from ?? base.length);
    let to = from;
    const took = [i, j];
    // the edits that touch each other here are one place
    for (let more = true; more; ) {
      more = false;
      for (; meets(a[i], from, to); i++, more = true) to = Math.max(to, (a[i] as TextEdit).to);
      for (; meets(b[j], from, to); j++, more = true) to = Math.max(to, (b[j] as TextEdit).to);
    }
    const their = a.slice(took[0], i);
    const own = b.slice(took[1], j);
    out += base.slice(pos, from) + place(base, from, to, their, own);
    pos = to;
  }
  return out + base.slice(pos);
}

const meets = (edit: TextEdit | undefined, from: number, to: number) =>
  !!edit && (edit.from < to || edit.from === from);

/** The place `from`..`to` of `base` after both sides' edits of it. */
function place(
  base: string,
  from: number,
  to: number,
  theirs: readonly TextEdit[],
  mine: readonly TextEdit[],
): string {
  const after = (edits: readonly TextEdit[]) => {
    let out = "";
    let pos = from;
    for (const e of edits) {
      out += base.slice(pos, e.from) + e.insert;
      pos = e.to;
    }
    return out + base.slice(pos, to);
  };
  if (!mine.length) return after(theirs);
  if (!theirs.length) return after(mine);
  const [x, y] = [after(theirs), after(mine)];
  if (x === y) return x;
  if (from === to && x.startsWith(y)) return x;
  if (from === to && y.startsWith(x)) return y;
  const typed = (edits: readonly TextEdit[]) => edits.map((e) => e.insert).join("");
  // both changed the same words: what each took away goes, what each wrote stays
  const pure = (edits: readonly TextEdit[]) => edits.every((e) => e.from === e.to);
  if (pure(mine) || pure(theirs)) {
    const [ins, other] = pure(mine) ? [mine, theirs] : [theirs, mine];
    let out = "";
    let pos = from;
    // an insertion into what the other replaced: after what they wrote there
    for (const e of [...other, ...ins].sort(
      (p, q) => p.from - q.from || (theirs.includes(p) ? -1 : 1),
    )) {
      if (e.from > pos) {
        out += base.slice(pos, e.from);
        pos = e.from;
      }
      out += e.insert;
      pos = Math.max(pos, e.to);
    }
    return out + base.slice(pos, to);
  }
  return typed(theirs) + typed(mine);
}
