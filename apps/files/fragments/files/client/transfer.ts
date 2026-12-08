// Drops and transfers, pure, tested in Node (tests/files-panels-model.test.ts): which drops are
// impossible (a folder into itself), which operations a drop offers (Copy and Move; only Copy
// onto the sources' own folder), and the steps a copy or a move takes under a clash choice
// (replace, keep both under free names, skip). As in the Theia prototype, a name this batch wrote
// is never overwritten by a later source of the same batch.
import { basenameOf, childOf, freeName, isWithin, parentOf } from "./model.js";

export type TransferOp = "copy" | "move";
export type ClashPolicy = "replace" | "keep-both" | "skip";

export interface TransferSource {
  readonly uri: string;
  readonly kind: "file" | "directory";
}

export interface TransferStep {
  readonly op: TransferOp;
  readonly from: string;
  readonly to: string;
  /** Whether an entry at `to` is replaced. */
  readonly replace: boolean;
}

export interface TransferPlan {
  readonly steps: TransferStep[];
  /** The sources left where they are (a clash skipped, or a move onto their own folder). */
  readonly skipped: string[];
}

/** A source that is the target or one of its ancestors: the drop is impossible. */
export function invalidDrop(
  sources: readonly TransferSource[],
  target: string,
): TransferSource | undefined {
  return sources.find((source) => isWithin(target, source.uri));
}

/** The operations a drop offers: Copy and Move, only Copy when every source is in the target. */
export function dropOptions(sources: readonly TransferSource[], target: string): TransferOp[] {
  return sources.length > 0 && sources.every((s) => parentOf(s.uri) === target)
    ? ["copy"]
    : ["copy", "move"];
}

/** The names of the sources from elsewhere that the target holds already. */
export function clashesOf(
  sources: readonly TransferSource[],
  target: string,
  existing: ReadonlySet<string>,
): string[] {
  return sources
    .filter((s) => parentOf(s.uri) !== target && existing.has(basenameOf(s.uri)))
    .map((s) => basenameOf(s.uri));
}

export function planTransfer(request: {
  readonly sources: readonly TransferSource[];
  readonly target: string;
  /** The names in the target folder. */
  readonly existing: ReadonlySet<string>;
  readonly op: TransferOp;
  readonly clash: ClashPolicy;
}): TransferPlan {
  const { sources, target, op, clash } = request;
  const steps: TransferStep[] = [];
  const skipped: string[] = [];
  const taken = new Set(request.existing);
  const written = new Set<string>();
  const add = (source: TransferSource, stepOp: TransferOp, name: string, replace: boolean) => {
    steps.push({ op: stepOp, from: source.uri, to: childOf(target, name), replace });
    taken.add(name);
    written.add(name);
  };
  for (const source of sources) {
    const name = basenameOf(source.uri);
    const folder = source.kind === "directory";
    if (parentOf(source.uri) === target) {
      if (op === "move") skipped.push(source.uri);
      else add(source, "copy", freeName(name, taken, folder), false);
      continue;
    }
    if (!taken.has(name)) add(source, op, name, false);
    else if (clash === "skip") skipped.push(source.uri);
    // Replacing an entry that holds a source of the batch would delete it first: keep both instead.
    else if (
      clash === "replace" &&
      !written.has(name) &&
      !sources.some((s) => isWithin(s.uri, childOf(target, name)))
    )
      add(source, op, name, true);
    else add(source, op, freeName(name, taken, folder), false);
  }
  return { steps, skipped };
}
