// What somebody else wrote, taken into the open editor. The blocks they did not touch stay the
// editor's own, with their keys, so the cursor stays where it is and Undo still finds what was
// typed here: the library moves its steps over patches that are said to come from elsewhere.

import type { EditorSelection, Patch, PortableTextBlock } from "@portabletext/editor";
import { defineBehavior, forward, raise } from "@portabletext/editor/behaviors";
import { diffMatchPatch, insert, set, unset } from "@portabletext/patches";
import { contentOf, isProperties, type MarkdownDocument } from "./document.js";
import { type KeptSelection, keptSelection, selectionOf } from "./selection.js";

type Span = { _type: string; _key: string; text?: unknown; marks?: string[] };
type Text = PortableTextBlock & { children: Span[]; markDefs?: { _key: string }[] };

const isText = (block: PortableTextBlock | undefined): block is Text =>
  block?._type === "block" && Array.isArray(block.children);
const isEmpty = (block: PortableTextBlock) =>
  isText(block) &&
  block.style === "normal" &&
  !block.listItem &&
  block.children.every((c) => c.text === "");

/** What `value` says, whatever its keys: a link's mark is told by its address. */
function saying(value: unknown): string {
  const plain = (at: unknown, links: ReadonlyMap<string, string>): unknown => {
    if (Array.isArray(at)) return at.map((item) => plain(item, links));
    if (!at || typeof at !== "object") return at;
    const { _key, markDefs, marks, ...rest } = at as Record<string, unknown>;
    const inner = Array.isArray(markDefs)
      ? new Map(markDefs.map((def) => [String(def._key), saying(def)]))
      : links;
    return {
      ...Object.fromEntries(Object.entries(rest).map(([name, v]) => [name, plain(v, inner)])),
      ...(Array.isArray(marks) ? { marks: marks.map((m) => links.get(m) ?? m) } : {}),
    };
  };
  return contentOf(plain(value, new Map()));
}

/** The longest list of pairs [i, j] in order where `a[i]` is `b[j]`. */
function pairs(a: readonly string[], b: readonly string[]): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  const most = Math.min(a.length, b.length) - start;
  while (end < most && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [n, m] = [a.length - start - end, b.length - start - end];
  const longest = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  const at = (i: number, j: number) => longest[i]?.[j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      (longest[i] as Uint32Array)[j] =
        a[start + i] === b[start + j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const found: [number, number][] = Array.from({ length: start }, (_, i) => [i, i]);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[start + i] === b[start + j]) found.push([start + i++, start + j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  for (let k = end; k > 0; k--) found.push([a.length - k, b.length - k]);
  return found;
}

/** The runs between the pairs, each of what only `a` and only `b` have. */
function gaps(found: readonly [number, number][], n: number, m: number) {
  const out: { a: number[]; b: number[] }[] = [];
  let [i, j] = [0, 0];
  for (const [toA, toB] of [...found, [n, m] as const]) {
    const range = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, k) => from + k);
    if (toA > i || toB > j) out.push({ a: range(i, toA), b: range(j, toB) });
    [i, j] = [toA + 1, toB + 1];
  }
  return out;
}

/** What each of the editor's blocks says in the text it was last written as: Markdown can spell a
 * block in another way than the editor holds it. */
function spoken(live: readonly PortableTextBlock[], written: readonly PortableTextBlock[]) {
  const own = live.map(saying);
  const said = written.map(saying);
  for (const { a, b } of gaps(pairs(own, said), own.length, said.length)) {
    const full = a.filter((i) => !isEmpty(live[i] as PortableTextBlock));
    if (full.length === b.length)
      for (const [k, i] of full.entries()) own[i] = said[b[k] as number] as string;
  }
  return own;
}

/** `next` in the place of `was`, with its keys, and the patches that make it so; undefined for a
 * block that is built in another way. */
function changed(was: PortableTextBlock, next: PortableTextBlock) {
  if (!isText(was) || !isText(next) || was.children.length !== next.children.length) return;
  if (saying(was.markDefs ?? []) !== saying(next.markDefs ?? [])) return;
  const shape = (block: Text) =>
    saying({
      ...block,
      children: block.children.map((c) => (c._type === "span" ? { ...c, text: "" } : c)),
    });
  // the same but for its words, its style, its box
  const { children, markDefs, _key } = was;
  if (shape({ ...next, _key, children, markDefs } as Text) !== shape(next)) return;
  const patches: Patch[] = [];
  const names = new Set([...Object.keys(was), ...Object.keys(next)]);
  for (const name of ["_key", "_type", "children", "markDefs"]) names.delete(name);
  for (const name of names) {
    const [old, value] = [was, next].map((block) => (block as Record<string, unknown>)[name]);
    if (contentOf(old) === contentOf(value)) continue;
    patches.push(
      value === undefined ? unset([{ _key }, name]) : set(value as never, [{ _key }, name]),
    );
  }
  const spans = children.map((child, i) => {
    const text = next.children[i]?.text;
    if (typeof child.text !== "string" || typeof text !== "string" || child.text === text)
      return child;
    patches.push(
      diffMatchPatch(child.text, text, [{ _key }, "children", { _key: child._key }, "text"]),
    );
    return { ...child, text };
  });
  return { block: { ...next, _key, markDefs, children: spans } as PortableTextBlock, patches };
}

/**
 * Takes `next`, the document as others left it, into an editor that holds `live`, which was last
 * written as `written`. Returns the document with the keys of the blocks that stay, what the
 * editor then holds, and the patches that make it so.
 */
export function takeIn(
  next: MarkdownDocument,
  live: readonly PortableTextBlock[],
  written: readonly PortableTextBlock[],
  /** The front matter as it is held beside the editor. */
  front?: PortableTextBlock,
  /** Whether a block was begun here, as by Enter: Undo takes it back whole. What others wrote in one
   * is a block of its own then, which it leaves. */
  begun: (key: string) => boolean = () => false,
): { document: MarkdownDocument; value: PortableTextBlock[]; patches: Patch[] } {
  const coming = next.blocks.filter((block) => !isProperties(block));
  const said = coming.map(saying);
  const found = pairs(spoken(live, written), said);
  /** The editor's block for each of `coming`, and the empty lines that stay after it (-1: first). */
  const blocks = new Map<number, PortableTextBlock>();
  const empty = new Map<number, PortableTextBlock[]>();
  const patches: Patch[] = [];
  const gone: PortableTextBlock[] = [];
  for (const [i, j] of found) blocks.set(j, live[i] as PortableTextBlock);
  // the one empty line of an empty note is not somebody's
  const kept = live.some((block) => !isEmpty(block)) && coming.length > 0;
  for (const { a, b } of gaps(found, live.length, coming.length)) {
    const full = a.filter((i) => !(kept && isEmpty(live[i] as PortableTextBlock)));
    const mates = full.length === b.length;
    full.forEach((i, k) => {
      const was = live[i] as PortableTextBlock;
      const j = b[k] as number;
      const same =
        mates && !begun(was._key) ? changed(was, coming[j] as PortableTextBlock) : undefined;
      if (same) {
        blocks.set(j, same.block);
        patches.push(...same.patches);
      } else gone.push(was);
    });
    for (const i of a) {
      if (full.includes(i)) continue;
      const before = full.filter((f) => f < i).length;
      const after = (b[0] ?? found.find(([at]) => at > i)?.[1] ?? coming.length) - 1;
      const at = mates ? after + before : after;
      empty.set(at, [...(empty.get(at) ?? []), live[i] as PortableTextBlock]);
    }
  }
  const value: PortableTextBlock[] = [];
  const first = live[0]?._key;
  const add = (block: PortableTextBlock) => {
    const last = value.at(-1)?._key;
    const items = [block] as never;
    patches.push(
      last !== undefined
        ? insert(items, "after", [{ _key: last }])
        : insert(items, "before", [first === undefined ? 0 : { _key: first }]),
    );
  };
  value.push(...(empty.get(-1) ?? []));
  coming.forEach((block, j) => {
    const own = blocks.get(j);
    if (!own) add(block);
    value.push(own ?? block, ...(empty.get(j) ?? []));
  });
  // after what comes: a note is never without a block
  if (!coming.length && gone.length) {
    const line = gone[0] as PortableTextBlock;
    const empty = {
      _type: "block",
      _key: `${line._key}-0`,
      style: "normal",
      markDefs: [],
      children: [{ _type: "span", _key: `${line._key}-1`, text: "", marks: [] }],
    } as PortableTextBlock;
    add(empty);
    value.push(empty);
  }
  patches.push(...gone.map((block) => unset([{ _key: block._key }])));

  const document: MarkdownDocument = {
    ...next,
    blocks: [],
    pieces: next.pieces.map((piece) => ({ ...piece, keys: [] })),
    read: new Map(),
  };
  let j = 0;
  for (const block of next.blocks) {
    const own = isProperties(block)
      ? front && saying(front) === saying(block)
        ? front
        : block
      : (blocks.get(j++) ?? block);
    const piece = next.read.get(block._key)?.piece ?? 0;
    document.blocks.push(own);
    document.read.set(own._key, { piece, content: contentOf(own) });
    document.pieces[piece]?.keys.push(own._key);
  }
  return {
    document,
    value,
    patches: patches.map((patch) => ({ ...patch, origin: "remote" })),
  };
}

/** Undo and redo leave the cursor in the text: the step that a note starts with takes it away,
 * and what is typed next would go to another place of the note. */
export const cursorKept = (["history.undo", "history.redo"] as const).map((on) =>
  defineBehavior<Record<string, unknown>, typeof on, { was: KeptSelection | undefined }>({
    on,
    guard: ({ snapshot: { context } }) => ({
      was: keptSelection(context.selection, context.value),
    }),
    actions: [
      ({ event }) => [forward(event)],
      ({ snapshot: { context } }, { was }) => {
        const at: EditorSelection = context.selection ? null : selectionOf(was, context.value);
        return at ? [raise({ type: "select", at })] : [];
      },
    ],
  }),
);
