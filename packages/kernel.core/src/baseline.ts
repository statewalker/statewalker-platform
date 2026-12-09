import semver from "semver";

/**
 * One fragment of an application's baseline: its id alone, any version the catalog serves as
 * its own (the version it does not merely offer as an upgrade), or its id and a semver range,
 * the highest of those versions inside the range.
 */
export type BaselineEntry = string | { readonly id: string; readonly range: string };

/** One archive an application's catalog serves (`archives/index.json`'s `archives`). */
export interface CatalogArchive {
  readonly id: string;
  /** The fragment's version (semver), as its `fragment.jsonc` says. */
  readonly version: string;
  /** The archive's content hash (`archiveHash`). */
  readonly hash: string;
  /** Where the archive is served, relative to the catalog. */
  readonly path: string;
  /**
   * A later version the catalog offers as an upgrade of the one it serves as the fragment's
   * own: a plain id never picks it, a range may.
   */
  readonly upgrade?: boolean;
}

/** The fragment id of a baseline entry. */
export function baselineId(entry: BaselineEntry): string {
  return typeof entry === "string" ? entry : entry.id;
}

const RANGE_OPTIONS = { includePrerelease: true };

/**
 * The catalog archive a baseline entry installs: for a plain id, the highest version the
 * catalog serves as the fragment's own; for a range, the highest of those inside it. Never a
 * version the catalog only offers as an upgrade: upgrades are the user's to take (and to roll
 * back), so a boot that installed one would undo a rollback. `undefined` when none
 * matches. Throws for a range that is not a semver range. Archives whose version is not semver
 * are never picked.
 */
export function pickArchive<A extends CatalogArchive>(
  catalog: readonly A[],
  entry: BaselineEntry,
): A | undefined {
  const id = baselineId(entry);
  const range = typeof entry === "string" ? undefined : entry.range;
  if (range !== undefined && !semver.validRange(range, RANGE_OPTIONS)) {
    throw new Error(`The baseline range of "${id}", "${range}", is not a semver range`);
  }
  let best: A | undefined;
  for (const archive of catalog) {
    if (archive.id !== id || !semver.valid(archive.version)) continue;
    if (archive.upgrade) continue;
    if (range !== undefined && !semver.satisfies(archive.version, range, RANGE_OPTIONS)) continue;
    if (!best || semver.gt(archive.version, best.version)) best = archive;
  }
  return best;
}
