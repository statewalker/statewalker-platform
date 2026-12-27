// The host's ARCHIVE STORE (statewalker/statewalker-root#980; ADR
// generic-fragment-do-and-run-time-loaded-code point 5): fragment archives uploaded at run time,
// kept by fragment id and content hash, one Durable Object per host (`STORE`, named "host").
//
// An archive is what @statewalker/devkit.app.node's `buildFragmentArchive` writes: its
// manifest (`fragment.json`: id, version, package, and per half its module file, hash and kept
// imports) and its modules by file name. Its full layout and manifest are #965's and #963's; this
// store needs only the id, the version and the halves. An upload is checked: every half's module
// is there and its SHA-256 matches its hash. The archive's own hash covers its id, its version
// and its halves' hashes, so the same build uploaded twice is one entry.
//
// The store also knows which app runtimes use each archive (`use`, `release`: a runtime's
// install, upgrade and remove), so removing an archive a runtime still has installed is refused,
// naming the runtimes. Repository versions are the runtimes' own (runtime-cell.ts `resolved`).

import type { Kv } from "@statewalker/core.sdk";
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
  /** The host bindings its server half declares (`bindings`): what the fragment supervisor puts
   * in its facet's env, and nothing else (statewalker/statewalker-root#981). Only `loader` is
   * given to a loaded fragment (ADR generic-fragment-do-and-run-time-loaded-code point 7). */
  bindings?: { loader?: true };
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

/** An archive's content hash: its id, its version, its halves' hashes and the bindings it
 * declares (only when it declares one, so an archive without keeps its hash). */
export function archiveHash(manifest: ArchiveManifest): Promise<string> {
  const halves = HALVES.map((h) => `${h}:${manifest.halves[h]?.hash ?? ""}`).join("\n");
  const bindings = manifest.bindings?.loader ? "\nbindings:loader" : "";
  return hash16(`${manifest.id}\n${manifest.version}\n${halves}${bindings}`);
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

/** The host's archive store. Until the publish policy is decided (statewalker-root#967), each
 * owner has a scope of their own: archives are uploaded, listed, resolved and removed within the
 * uploader's, so one user's upload never resolves another's install, and an archive's app
 * runtimes are its owner's own. */
export class ArchiveStoreCell {
  readonly kv: Kv;

  constructor(storage: DoSqlStorage) {
    this.kv = sqlKv(storage.sql);
  }

  /** Stores `archive` once its modules match their hashes; answers its entry. */
  async put(owner: string, archive: StoredArchive): Promise<Omit<ArchiveEntry, "runtimes">> {
    checkOwner(owner);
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
    const key = `archive/${owner}/${manifest.id}@${hash}`;
    if (!this.kv.get(key)) this.kv.put(key, { manifest, files: kept } satisfies StoredArchive);
    return { id: manifest.id, version: manifest.version, hash };
  }

  /** Every archive `owner` uploaded (of fragment `id`, if given), by id and version, with the
   * app runtimes that have it installed. */
  list(owner: string, id?: string): ArchiveEntry[] {
    checkOwner(owner);
    const prefix = `archive/${owner}/`;
    const out: ArchiveEntry[] = [];
    for (const [key, value] of this.kv.list(id ? `${prefix}${id}@` : prefix)) {
      const { manifest } = value as StoredArchive;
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

  /** The archive `id`@`hash` that `owner` uploaded, or undefined. */
  get(owner: string, id: string, hash: string): StoredArchive | undefined {
    checkOwner(owner);
    return this.kv.get<StoredArchive>(`archive/${owner}/${id}@${hash}`);
  }

  /** The client half of `owner`'s archive `id`@`hash`: its hash and its code; undefined when the
   * archive has none. */
  client(owner: string, id: string, hash: string): { hash: string; code: string } | undefined {
    const archive = this.get(owner, id, hash);
    const half = archive?.manifest.halves.client;
    return half && { hash: half.hash, code: archive?.files[half.file] as string };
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
  }

  /** App runtime `runtime` has installed `owner`'s `id`@`hash` (its install or upgrade). */
  use(owner: string, runtime: string, id: string, hash: string): void {
    if (!this.get(owner, id, hash)) throw new Error(`No archive ${id}@${hash} in the store`);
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
