// Which archive a boot installs: the one the catalog and the application's baseline pick
// (statewalker/statewalker-root#628), and for a fragment the profile records, whether to install
// again the archive the profile keeps (statewalker/statewalker-root#262).
import {
  type BaselineEntry,
  type CatalogArchive,
  type FragmentRecord,
  pickArchive,
} from "@statewalker/kernel-legacy.core";

/** One archive of the catalog, as the app's build lists it. */
export interface CatalogEntry extends CatalogArchive {
  /**
   * The folder its files are served from unpacked, relative to `archives/` (`<id>/`, or
   * `<id>@<version>/` for a version offered as an upgrade): the boot fetches its root files
   * there, and its code loads from there.
   */
  readonly root?: string;
}

/**
 * `archives/index.json`: the fragments the app's catalog offers, the later versions of each it
 * offers as upgrades (statewalker/statewalker-root#262), served at `archives/<id>@<version>/`, and
 * every archive with its version, hash and path (statewalker/statewalker-root#628).
 */
export interface CatalogIndex {
  readonly fragments?: readonly string[];
  readonly upgrades?: Readonly<Record<string, readonly string[]>>;
  readonly archives?: readonly CatalogEntry[];
}

/** Where the app serves its archives: the catalog's index, and the folder of each version. */
export interface ArchiveRoots {
  index(): Promise<CatalogIndex>;
  /** The folder of `id`'s archive at `version`: its own, else the catalog's (`archives/<id>/`). */
  rootOf(id: string, version?: string): Promise<URL>;
  /**
   * The folder of the archive a baseline entry (or the id of a fragment the profile records)
   * installs: the catalog archive `pickArchive` picks for it. A plain id the catalog lists no
   * archive of is looked for in `archives/<id>/`; a range nothing in the catalog meets throws.
   */
  installRootOf(entry: BaselineEntry): Promise<URL>;
}

/** The folder of a catalog entry, under `archives/` (`<id>/` when the entry does not say). */
function folderOf(base: URL, entry: CatalogEntry): URL {
  return new URL(`archives/${entry.root ?? `${entry.id}/`}`, base);
}

/** The archive roots of a catalog index already read, under `base`. */
export function catalogRoots(base: URL, index: () => Promise<CatalogIndex>): ArchiveRoots {
  return {
    index,
    async rootOf(id, version) {
      const catalog = await index();
      const entry =
        version === undefined
          ? undefined
          : catalog.archives?.find((a) => a.id === id && a.version === version);
      if (entry) return folderOf(base, entry);
      const versioned = version !== undefined && catalog.upgrades?.[id]?.includes(version);
      return new URL(`archives/${versioned ? `${id}@${version}` : id}/`, base);
    },
    async installRootOf(entry) {
      const archives = (await index()).archives ?? [];
      const picked = pickArchive(archives, entry);
      if (picked) return folderOf(base, picked);
      // No catalog of archives (an older build, or index.json not answering): the fragment's
      // folder, as before ranges. Only a catalog that lists archives can refuse a range.
      if (typeof entry === "string" || archives.length === 0)
        return new URL(`archives/${typeof entry === "string" ? entry : entry.id}/`, base);
      throw new Error(`The catalog has no archive of ${entry.id} in the range ${entry.range}`);
    },
  };
}

/** The archive roots the app serves under `base`, its catalog fetched once (again after any failure: a network error or a status other than 2xx). */
export function archiveRoots(base: URL): ArchiveRoots {
  let loaded: Promise<CatalogIndex> | undefined;
  return catalogRoots(base, () => {
    loaded ??= fetch(new URL("archives/index.json", base))
      .then((response) => {
        if (!response.ok) throw new Error(`archives/index.json: ${response.status}`);
        return response.json() as Promise<CatalogIndex>;
      })
      .catch(() => {
        loaded = undefined; // tried again next time
        return {};
      });
    return loaded;
  });
}

/**
 * Whether to install again the archive the profile keeps for a recorded fragment, rather than the
 * one the catalog serves: only when an upgrade or a rollback left it, that is when the record holds
 * an upgrade (kept while it can be rolled back) or a version the catalog offers as an upgrade. A
 * recorded version the catalog serves, or one the app's update replaced, takes the catalog's.
 */
export function reinstallFromProfile(
  record: FragmentRecord | undefined,
  servedVersion: unknown,
  upgradesOffered: readonly string[],
): boolean {
  if (!record || record.version === servedVersion) return false;
  return record.upgrade !== undefined || upgradesOffered.includes(record.version);
}
