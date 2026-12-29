// The host's ARCHIVE STORE (statewalker/statewalker-root#980; ADR
// generic-fragment-do-and-run-time-loaded-code point 5): fragment archives uploaded at run time,
// kept by fragment id and content hash, one Durable Object per host (`STORE`, named "host").
//
// An archive is what @statewalker/devkit.app.node's `buildFragmentArchive` writes: its
// `fragment.json` (version 1, core.sdk manifest.ts) and the files it lists. An upload is checked:
// the manifest is one this host reads, every file is there with the SHA-256 it says, and each half
// Workers load is within its limit (`RUNTIME_CODE_LIMIT`, `SERVER_CODE_LIMIT`). The archive's own
// hash is its `fragment.json`'s, so the same build uploaded twice is one entry.
//
// An archive built before manifests had a version (one module per half, named by its hash) is taken
// and run as before, under the hash it had. A row keeps the archive as a host runs it
// (`ArchiveManifest`), which hosts older than the new manifest read too: after a rollback they run
// what is stored, and refuse new uploads of the new form alone.
//
// The store also knows which app runtimes use each archive (`use`, `release`: a runtime's
// install, upgrade and remove), so removing an archive a runtime still has installed is refused,
// naming the runtimes. Repository versions are the runtimes' own (runtime-cell.ts `resolved`).

import type { Kv } from "@statewalker/core.sdk";
import {
  type ArchiveManifest,
  archiveHash,
  archiveOf,
  checkCodeSize,
  checkFiles,
  HALF_NAMES,
  hash16,
  type StoredArchive,
  type UploadedArchive,
} from "@statewalker/core.sdk/archive";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { sqlKv } from "./kv.js";

// what an archive is, and the limits of its code: the recipe's (core.sdk archive.ts)
export {
  type ArchiveHalf,
  type ArchiveManifest,
  archiveHash,
  type BuiltArchive,
  checkCodeSize,
  type FragmentManifest,
  hash16,
  RUNTIME_CODE_LIMIT,
  SERVER_CODE_LIMIT,
  type StoredArchive,
  type UploadedArchive,
} from "@statewalker/core.sdk/archive";

/** An archive in the store's list: which app runtimes have it installed. */
export interface ArchiveEntry {
  id: string;
  version: string;
  hash: string;
  runtimes: string[];
}

/** An archive's client half and its styles, each with its hash. */
export interface ArchivedClient {
  hash: string;
  code: string;
  styles?: { hash: string; code: string };
}

/** The store's one object per host: `env.STORE.getByName(STORE_OBJECT)`. */
export const STORE_OBJECT = "host";

const HALVES = HALF_NAMES;

/** A repository version: the set of archives an app runtime has installed ("" for none: the
 * host's compiled-in catalog alone). */
export async function repositoryVersion(
  resolved: Record<string, { archive: string }>,
): Promise<string> {
  const ids = Object.keys(resolved).sort();
  if (!ids.length) return "";
  return hash16(ids.map((id) => `${id}@${resolved[id]?.archive}`).join("\n"));
}

/** An archive's row: its manifest. Its modules are rows of their own, in parts (`PART`), for a row
 * holds 8 MB at most on Cloudflare; an archive stored before that has them beside the manifest. */
interface ArchiveRow {
  manifest: ArchiveManifest;
  files?: Record<string, string>;
}
/** The characters of a module in one row: at most 1.5 MB of JSON, whatever they are, for some hosts
 * allow 2 MB in a row. */
const PART = 250_000;

const ID = /^[a-z0-9][a-z0-9.-]*$/;
const HASH = /^[0-9a-f]{16}$/;

/** Compares two versions by semver precedence: the dotted numbers part by part ("1.10.0" after
 * "1.9.0"), a prerelease before its release ("1.0.0-beta.1" before "1.0.0"), build metadata
 * ("+build") ignored. */
export function compareArchiveVersions(a: string, b: string): number {
  const split = (v: string) => {
    const core = v.split("+")[0] ?? "";
    const dash = core.indexOf("-");
    return dash < 0 ? [core, ""] : [core.slice(0, dash), core.slice(dash + 1)];
  };
  const parts = (x: string, y: string) => {
    const px = x.split(".");
    const py = y.split(".");
    for (let i = 0; i < Math.max(px.length, py.length); i++) {
      const s = px[i];
      const t = py[i];
      if (s === undefined) return -1;
      if (t === undefined) return 1;
      const numeric = /^\d+$/.test(s) && /^\d+$/.test(t);
      const d = numeric
        ? Number(s) - Number(t)
        : /^\d+$/.test(s)
          ? -1
          : /^\d+$/.test(t)
            ? 1
            : s.localeCompare(t);
      if (d) return d;
    }
    return 0;
  };
  const [ca, pa] = split(a);
  const [cb, pb] = split(b);
  const core = parts(ca as string, cb as string);
  if (core) return core;
  if (pa === pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  return parts(pa, pb as string);
}

/** An owner names a scope of the store: no "/" (runtime ids are `owner/name`). */
function checkOwner(owner: string) {
  if (typeof owner !== "string" || !owner || owner.includes("/"))
    throw new Error(`Not an owner: ${owner}`);
}

/** Throws unless each half of an archive of the earlier form is a module named by a half and its
 * hash; the server half may be the runtime's. */
function checkHalves({ id, halves }: ArchiveManifest) {
  if (!halves.runtime) throw new Error(`${id}: the archive has no runtime half`);
  for (const name of HALVES) {
    const half = halves[name];
    if (
      half &&
      (!HASH.test(half.hash) || !HALVES.some((h) => half.file === `${h}.${half.hash}.js`))
    )
      throw new Error(`${id}: the ${name} half's file and hash don't match its name`);
  }
}

/** The host's archive store. Until the publish policy is decided (statewalker-root#967), each
 * owner has a scope of their own: archives are uploaded, listed, resolved and removed within the
 * uploader's, so one user's upload never resolves another's install, and an archive's app
 * runtimes are its owner's own. */
export class ArchiveStoreCell {
  readonly kv: Kv;

  constructor(storage: DoSqlStorage) {
    this.kv = sqlKv(storage.sql);
  }

  /** Stores `archive` once its files match their hashes and its code fits the limit; answers its entry. */
  async put(owner: string, archive: UploadedArchive): Promise<Omit<ArchiveEntry, "runtimes">> {
    checkOwner(owner);
    const uploaded = archive?.manifest;
    if (!uploaded || !ID.test(String(uploaded.id)) || typeof uploaded.version !== "string")
      throw new Error("An archive needs a manifest with a fragment id and a version");
    const manifest = archiveOf(uploaded);
    if (!manifest.manifest) checkHalves(manifest);
    const kept = await checkFiles(manifest, archive.files);
    checkCodeSize({ manifest, files: kept });
    const hash = await archiveHash(manifest);
    const key = `archive/${owner}/${manifest.id}@${hash}`;
    if (!this.kv.get(key)) {
      for (const [file, code] of Object.entries(kept))
        for (let n = 0; n * PART < code.length; n++)
          this.kv.put(
            `${this.#code(owner, manifest.id, hash)}${file}/${String(n).padStart(4, "0")}`,
            code.slice(n * PART, (n + 1) * PART),
          );
      // last: an archive that is listed has all its code
      this.kv.put(key, { manifest } satisfies ArchiveRow);
    }
    return { id: manifest.id, version: manifest.version, hash };
  }

  /** Every archive `owner` uploaded (of fragment `id`, if given), by id and version, with the
   * app runtimes that have it installed. */
  list(owner: string, id?: string): ArchiveEntry[] {
    checkOwner(owner);
    const prefix = `archive/${owner}/`;
    const out: ArchiveEntry[] = [];
    for (const [key, value] of this.kv.list(id ? `${prefix}${id}@` : prefix)) {
      const { manifest } = value as ArchiveRow;
      const hash = key.slice(key.lastIndexOf("@") + 1);
      out.push({
        id: manifest.id,
        version: manifest.version,
        hash,
        runtimes: this.#users(owner, manifest.id, hash),
      });
    }
    return out.sort(
      (a, b) => a.id.localeCompare(b.id) || compareArchiveVersions(a.version, b.version),
    );
  }

  /** The archive `id`@`hash` that `owner` uploaded, or undefined; with `halves`, the modules of
   * those halves alone, and the styles only when asked for. */
  get(
    owner: string,
    id: string,
    hash: string,
    halves: readonly ((typeof HALVES)[number] | "styles")[] = HALVES,
  ): StoredArchive | undefined {
    checkOwner(owner);
    const row = this.kv.get<ArchiveRow>(`archive/${owner}/${id}@${hash}`);
    if (!row) return undefined;
    const files: Record<string, string> = {};
    const { manifest } = row;
    for (const name of halves) {
      const file = (name === "styles" ? manifest.styles : manifest.halves[name])?.file;
      if (file && files[file] === undefined)
        files[file] =
          row.files?.[file] ??
          this.kv
            .list(`${this.#code(owner, id, hash)}${file}/`)
            .map(([, part]) => part)
            .join("");
    }
    return { manifest, files };
  }

  /** Where the parts of an archive's modules are. */
  #code = (owner: string, id: string, hash: string) => `code/${owner}/${id}@${hash}/`;

  /** The client half of `owner`'s archive `id`@`hash`: its hash and its code, and those of its
   * styles; undefined when the archive has none. */
  client(owner: string, id: string, hash: string): ArchivedClient | undefined {
    const archive = this.get(owner, id, hash, ["client", "styles"]);
    const half = archive?.manifest.halves.client;
    if (!archive || !half) return undefined;
    const { styles } = archive.manifest;
    return {
      hash: half.hash,
      code: archive.files[half.file] as string,
      ...(styles ? { styles: { hash: styles.hash, code: archive.files[styles.file] ?? "" } } : {}),
    };
  }

  /** The newest archive of fragment `id` (by version) that `owner` uploaded, or undefined. */
  latest(owner: string, id: string): ArchiveEntry | undefined {
    return this.list(owner, id).at(-1);
  }

  /** Removes `owner`'s archive `id`@`hash`; refused while an app runtime has it installed. */
  remove(owner: string, id: string, hash: string): void {
    const users = this.#users(owner, id, hash);
    if (users.length)
      throw new Error(`${id}@${hash} is installed in app runtimes ${users.join(", ")}`);
    this.kv.delete(`archive/${owner}/${id}@${hash}`);
    for (const [key] of this.kv.list(this.#code(owner, id, hash))) this.kv.delete(key);
  }

  /** App runtime `runtime` has installed `owner`'s `id`@`hash` (its install or upgrade). */
  use(owner: string, runtime: string, id: string, hash: string): void {
    if (!this.get(owner, id, hash, [])) throw new Error(`No archive ${id}@${hash} in the store`);
    this.kv.put(`user/${owner}/${id}@${hash}/${runtime}`, true);
  }

  /** App runtime `runtime` no longer has `id`@`hash` installed (its upgrade, remove or purge). */
  release(owner: string, runtime: string, id: string, hash: string): void {
    checkOwner(owner);
    this.kv.delete(`user/${owner}/${id}@${hash}/${runtime}`);
  }

  #users(owner: string, id: string, hash: string): string[] {
    checkOwner(owner);
    const prefix = `user/${owner}/${id}@${hash}/`;
    return this.kv.list(prefix).map(([k]) => k.slice(prefix.length));
  }
}
