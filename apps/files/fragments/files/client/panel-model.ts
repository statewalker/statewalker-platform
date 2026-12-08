// The file panels' pure parts, tested in Node (tests/files-panels-model.test.ts): a panel's order
// (folders first in both directions, then the sorted column, ties by name), its breadcrumb (the
// mount root down to the folder) and where Go Up leads (never above a mount's root).
import { extensionOf, isMountRoot, parentOf, pathOf, uriOf } from "./model.js";

export type SortColumn = "name" | "size" | "modified" | "type";

export interface SortState {
  readonly column: SortColumn;
  readonly direction: "asc" | "desc";
}

export const DEFAULT_SORT: SortState = { column: "name", direction: "asc" };

const COLUMNS: readonly SortColumn[] = ["name", "size", "modified", "type"];

/** A sort read back from a panel's saved input; the default when it is not one. */
export function sortOf(value: unknown): SortState {
  const v = value as Partial<SortState> | undefined;
  return v &&
    COLUMNS.includes(v.column as SortColumn) &&
    (v.direction === "asc" || v.direction === "desc")
    ? { column: v.column as SortColumn, direction: v.direction }
    : DEFAULT_SORT;
}

export interface SortEntry {
  readonly name: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
  readonly mtime?: number;
}

/** Folders first (in both directions), then the column; ties broken by name. */
export function compareEntries(state: SortState): (a: SortEntry, b: SortEntry) => number {
  const loose = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const strict = new Intl.Collator(undefined, { numeric: true, sensitivity: "variant" });
  const byName = (a: SortEntry, b: SortEntry) =>
    loose.compare(a.name, b.name) || strict.compare(a.name, b.name);
  const sign = state.direction === "asc" ? 1 : -1;
  return (a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    let order = 0;
    if (state.column === "size") order = (a.size ?? 0) - (b.size ?? 0);
    else if (state.column === "modified") order = (a.mtime ?? 0) - (b.mtime ?? 0);
    else if (state.column === "type")
      order = loose.compare(extensionOf(a.name), extensionOf(b.name));
    return sign * (order || byName(a, b));
  };
}

/** Clicking a column header: the active column reverses, another column starts ascending. */
export function toggleSort(state: SortState, column: SortColumn): SortState {
  if (state.column === column)
    return { column, direction: state.direction === "asc" ? "desc" : "asc" };
  return { column, direction: "asc" };
}

/** The breadcrumb of a folder: its mount root, then each folder down to it. */
export function crumbsOf(folder: string): string[] {
  const segments = pathOf(folder).split("/").filter(Boolean);
  return segments.map((_, i) => uriOf(`/${segments.slice(0, i + 1).join("/")}`));
}

/** Where Go Up leads: the parent folder, nothing at a mount's root (or above). */
export function parentWithin(folder: string): string | undefined {
  if (pathOf(folder) === "/" || isMountRoot(folder)) return undefined;
  return parentOf(folder);
}

/** A modification time as a panel shows it (`locale`'s short date and time). */
export function formatDate(mtime: number, locale?: string): string {
  if (!mtime) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(
    new Date(mtime),
  );
}
