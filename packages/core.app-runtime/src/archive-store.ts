// The host's ARCHIVE STORE (statewalker/statewalker-root#980; ADR
// generic-fragment-do-and-run-time-loaded-code point 5): fragment archives uploaded at run time,
// kept by fragment id and content hash, one Durable Object per host (`STORE`, named "host").
//
// An archive is what @statewalker/devkit.app-shell.node's `buildFragmentArchive` writes: its
// manifest (`fragment.json`: id, version, package, and per half its module file, hash and kept
// imports) and its modules by file name. Its full layout and manifest are #965's and #963's; this
// store needs only the id, the version and the halves. An upload is checked: every half's module
// is there and its SHA-256 matches its hash. The archive's own hash covers its id, its version
// and its halves' hashes, so the same build uploaded twice is one entry.
//
// The store also knows which app runtimes use each archive (`use`, `release`: a runtime's
// install, upgrade and remove), so removing an archive a runtime still has installed is refused,
// naming the runtimes. Repository versions are the runtimes' own (runtime-cell.ts `resolved`).

import type { Kv } from "@statewalker/core.kernel";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { sqlKv } from "./kv.js";

/** One half of an archive: its module file, its content hash and the bare imports it keeps. */
export interface ArchiveHalf {
  file: string;
  hash: string;
  /** Its static imports: what the host must provide for the module to load. */
  imports: string[];
  /** What it reaches only at run time (a dynamic `import()`, a guarded `require`). */
  optional?: string[];
}

/** An archive's `fragment.json`. */
export interface ArchiveManifest {
  id: string;
  version: string;
  /** The fragment's package name. */
  package: string;
  halves: { runtime: ArchiveHalf; server?: ArchiveHalf; client?: ArchiveHalf };
}

/** An archive as the store keeps it: its manifest and its modules by file name. */
export interface StoredArchive {
  manifest: ArchiveManifest;
  files: Record<string, string>;
}

/** An archive in the store's list: which app runtimes have it installed. */
export interface ArchiveEntry {
  id: string;
  version: string;
  hash: string;
  runtimes: string[];
}

/** The store's one object per host: `env.STORE.getByName(STORE_OBJECT)`. */
export const STORE_OBJECT = "host";

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The first 16 hex digits of the SHA-256 of `text`: an archive's and a half's hash. */
export async function hash16(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).slice(0, 16);
}

const HALVES = ["runtime", "server", "client"] as const;

/** An archive's content hash: its id, its version and its halves' hashes. */
export function archiveHash(manifest: ArchiveManifest): Promise<string> {
  const halves = HALVES.map((h) => `${h}:${manifest.halves[h]?.hash ?? ""}`).join("\n");
  return hash16(`${manifest.id}\n${manifest.version}\n${halves}`);
}

/** A repository version: the set of archives an app runtime has installed ("" for none: the
 * host's compiled-in catalog alone). */
export async function repositoryVersion(
  resolved: Record<string, { archive: string }>,
): Promise<string> {
  const ids = Object.keys(resolved).sort();
  if (!ids.length) return "";
  return hash16(ids.map((id) => `${id}@${resolved[id]?.archive}`).join("\n"));
}

const ID = /^[a-z0-9][a-z0-9.-]*$/;
const HASH = /^[0-9a-f]{16}$/;

/** Compares two dotted versions numerically, part by part ("1.10.0" after "1.9.0"). */
function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.+-]/);
  const pb = b.split(/[.+-]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "";
    const y = pb[i] ?? "";
    const nx = Number(x);
    const ny = Number(y);
    const d =
      Number.isInteger(nx) && Number.isInteger(ny) && x !== "" && y !== ""
        ? nx - ny
        : x.localeCompare(y);
    if (d) return d;
  }
  return 0;
}

export class ArchiveStoreCell {
  readonly kv: Kv;

  constructor(storage: DoSqlStorage) {
    this.kv = sqlKv(storage.sql);
  }

  /** Stores `archive` once its modules match their hashes; answers its entry. */
  async put(archive: StoredArchive): Promise<Omit<ArchiveEntry, "runtimes">> {
    const { manifest, files } = archive ?? ({} as StoredArchive);
    if (!manifest || !ID.test(String(manifest.id)) || typeof manifest.version !== "string")
      throw new Error("An archive needs a manifest with a fragment id and a version");
    if (!manifest.halves?.runtime)
      throw new Error(`${manifest.id}: the archive has no runtime half`);
    const kept: Record<string, string> = {};
    for (const name of HALVES) {
      const half = manifest.halves[name];
      if (!half) continue;
      // a half's module is named by a half and its hash; the server half shares the runtime's
      if (!HASH.test(half.hash) || !HALVES.some((h) => half.file === `${h}.${half.hash}.js`))
        throw new Error(`${manifest.id}: the ${name} half's file and hash don't match its name`);
      const code = files?.[half.file];
      if (typeof code !== "string")
        throw new Error(`${manifest.id}: the archive has no module ${half.file}`);
      if ((await hash16(code)) !== half.hash)
        throw new Error(`${manifest.id}: ${half.file} doesn't match its hash ${half.hash}`);
      kept[half.file] = code;
    }
    const hash = await archiveHash(manifest);
    const key = `${manifest.id}@${hash}`;
    if (!this.kv.get(`archive/${key}`))
      this.kv.put(`archive/${key}`, { manifest, files: kept } satisfies StoredArchive);
    return { id: manifest.id, version: manifest.version, hash };
  }

  /** Every archive (of fragment `id`, if given), by id and version. */
  list(id?: string): ArchiveEntry[] {
    const out: ArchiveEntry[] = [];
    for (const [key, value] of this.kv.list(id ? `archive/${id}@` : "archive/")) {
      const { manifest } = value as StoredArchive;
      const hash = key.slice(key.lastIndexOf("@") + 1);
      out.push({
        id: manifest.id,
        version: manifest.version,
        hash,
        runtimes: this.#users(manifest.id, hash),
      });
    }
    return out.sort((a, b) => a.id.localeCompare(b.id) || compareVersions(a.version, b.version));
  }

  /** The archive `id`@`hash`, or undefined. */
  get(id: string, hash: string): StoredArchive | undefined {
    return this.kv.get<StoredArchive>(`archive/${id}@${hash}`);
  }

  /** The newest archive of fragment `id` (by version), or undefined. */
  latest(id: string): ArchiveEntry | undefined {
    return this.list(id).at(-1);
  }

  /** Removes the archive `id`@`hash`; refused while an app runtime has it installed. */
  remove(id: string, hash: string): void {
    const users = this.#users(id, hash);
    if (users.length)
      throw new Error(`${id}@${hash} is installed in app runtimes ${users.join(", ")}`);
    this.kv.delete(`archive/${id}@${hash}`);
  }

  /** App runtime `runtime` has installed `id`@`hash` (its install or upgrade). */
  use(runtime: string, id: string, hash: string): void {
    if (!this.get(id, hash)) throw new Error(`No archive ${id}@${hash} in the store`);
    this.kv.put(`user/${id}@${hash}/${runtime}`, true);
  }

  /** App runtime `runtime` no longer has `id`@`hash` installed (its upgrade or remove). */
  release(runtime: string, id: string, hash: string): void {
    this.kv.delete(`user/${id}@${hash}/${runtime}`);
  }

  #users(id: string, hash: string): string[] {
    const prefix = `user/${id}@${hash}/`;
    return this.kv.list(prefix).map(([k]) => k.slice(prefix.length));
  }
}
