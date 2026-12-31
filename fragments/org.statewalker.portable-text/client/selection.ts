// The cursor as the view's state keeps it. The blocks' keys are made as a document is read, so a
// document read again has others: its blocks and their children are named by their index instead.

import type { EditorSelection, EditorSelectionPoint } from "@portabletext/editor";

type Step = string | number;
interface Point {
  path: Step[];
  offset: number;
}
export interface KeptSelection {
  anchor: Point;
  focus: Point;
}

type Keyed = { _key?: string } & Record<string, unknown>;

/** `path` with the indexes of what its keys name in `value`. */
function indexed({ path, offset }: EditorSelectionPoint, value: unknown): Point | undefined {
  const steps: Step[] = [];
  let at = value;
  for (const step of path) {
    if (typeof step === "string") {
      steps.push(step);
      at = (at as Keyed | undefined)?.[step];
      continue;
    }
    if (!Array.isArray(at) || typeof step !== "object" || !("_key" in step)) return undefined;
    const i = at.findIndex((item: Keyed) => item._key === step._key);
    if (i < 0) return undefined;
    steps.push(i);
    at = at[i];
  }
  return { path: steps, offset };
}

/** The reverse, in a value that may have changed: undefined when nothing is there now. */
function keyed(point: unknown, value: unknown): EditorSelectionPoint | undefined {
  const { path, offset } = (point ?? {}) as Partial<Point>;
  if (!Array.isArray(path) || !path.length || !Number.isInteger(offset)) return undefined;
  const steps: EditorSelectionPoint["path"] = [];
  let at = value;
  for (const step of path) {
    if (typeof step === "string") {
      steps.push(step);
      at = (at as Keyed | undefined)?.[step];
      continue;
    }
    const item = Array.isArray(at) ? (at[step] as Keyed | undefined) : undefined;
    if (!item?._key) return undefined;
    steps.push({ _key: item._key });
    at = item;
  }
  const text = (at as Keyed).text;
  return {
    path: steps,
    offset: typeof text === "string" ? Math.min(Number(offset), text.length) : 0,
  };
}

export function keptSelection(
  selection: EditorSelection,
  value: unknown,
): KeptSelection | undefined {
  const anchor = selection && indexed(selection.anchor, value);
  const focus = selection && indexed(selection.focus, value);
  return anchor && focus ? { anchor, focus } : undefined;
}

export function selectionOf(kept: unknown, value: unknown): EditorSelection {
  const { anchor, focus } = (kept ?? {}) as Partial<KeptSelection>;
  const from = keyed(anchor, value);
  const to = keyed(focus, value);
  return from && to ? { anchor: from, focus: to } : null;
}

/** A block without the keys made as it was read. */
const plain = (block: unknown) =>
  JSON.stringify(block, (name, value) => (name === "_key" ? undefined : value));

/** `kept` in `next`, whose blocks others changed: with its block when that one is below what
 * changed, as it is otherwise. */
export function moved(
  kept: KeptSelection,
  was: readonly unknown[],
  next: readonly unknown[],
): KeptSelection {
  let same = 0;
  const least = Math.min(was.length, next.length);
  while (same < least && plain(was[was.length - 1 - same]) === plain(next[next.length - 1 - same]))
    same++;
  const shift = next.length - was.length;
  const at = ({ path: [block, ...rest], offset }: Point): Point => ({
    path: [
      typeof block === "number" && block >= was.length - same ? block + shift : (block as Step),
      ...rest,
    ],
    offset,
  });
  return shift ? { anchor: at(kept.anchor), focus: at(kept.focus) } : kept;
}
