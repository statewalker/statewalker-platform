// The types of npm packages, for the language service: a package's declarations (`.d.ts`) and its
// package.json, taken from the npm registry's archive of it. One request finds the version, one
// brings the archive, so a package of hundreds of files is not hundreds of requests. They are kept
// in memory, for every program of the fragment's instance, and never stored.

import type { npmRegistrySource } from "@statewalker/webrun-modules";
import { typesRegistry } from "./libs.js";
import { atMost, TOO_LARGE, unpack } from "./unpack.js";

/** A package as a program has it: its declarations; or why it has none. */
export type Package =
  | {
      state: "here";
      files: ReadonlyMap<string, string>;
      size: number;
      /** The paths of its other files: a module of it without types is still there. */
      others: ReadonlySet<string>;
    }
  /** The registry has no package of that name. */
  | { state: "absent" }
  /** Its archive or its declarations are over the limits. */
  | { state: "too-large" }
  /** The registry was not reached, or has no such version: asked again after a while. */
  | { state: "failed"; until: number };

/** The largest archive taken and the longest list of versions, in bytes, and the most characters of
 * one package's declarations. */
const MAX_ARCHIVE = 10_000_000;
const MAX_VERSIONS = 30_000_000;
export const MAX_DECLARATIONS = 6_000_000;
/** The most characters of declarations kept, beyond those a program uses. */
const KEEP = 24_000_000;
/** How long a registry has to answer, and how long one that did not is left alone, in ms. */
const PATIENCE = 20_000;
const RETRY = 60_000;

/** The files TypeScript reads of a package. */
export const DECLARATIONS = /(?:\.d\.(?:[^/]+\.)?[cm]?ts|(?:^|\/)package\.json)$/;

/** At most this many files of an archive are looked at. */
const MAX_FILES = 50_000;

/** What the language service needs of an archive, the rest passed over. */
async function declarationsOf(archive: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<Package> {
  const files = new Map<string, string>();
  const others = new Set<string>();
  let size = 0;
  let count = 0;
  const wanted = (path: string, bytes: number) => {
    if (++count > MAX_FILES) throw new Error(TOO_LARGE);
    if (!DECLARATIONS.test(path)) return false;
    // a character is a byte, or a few
    if (size + bytes / 3 > MAX_DECLARATIONS) throw new Error(TOO_LARGE);
    return true;
  };
  for await (const { path, text } of unpack(archive.pipeThrough(atMost(MAX_ARCHIVE)), wanted)) {
    if (text === undefined) {
      others.add(path);
      continue;
    }
    size += text.length;
    if (size > MAX_DECLARATIONS) throw new Error(TOO_LARGE);
    files.set(path, text);
  }
  return { state: "here", files, others, size };
}

async function download(
  sourceOf: typeof npmRegistrySource,
  name: string,
  range: string | undefined,
): Promise<Package> {
  let absent = false;
  let first = true;
  let got: Package | undefined;
  // it finds the version; the archive is read here, for it would unpack all of it
  const source = sourceOf({
    registryUrl: typesRegistry(),
    fetch: async (url: RequestInfo | URL) => {
      const describing = first;
      first = false;
      const res = await fetch(url, {
        // the versions alone, not every version's readme and history
        headers: describing ? { accept: "application/vnd.npm.install-v1+json" } : {},
        signal: AbortSignal.timeout(PATIENCE),
      });
      if (describing && res.status === 404) absent = true;
      if (!res.ok || !res.body) return res;
      if (describing) return new Response(res.body.pipeThrough(atMost(MAX_VERSIONS)));
      got = await declarationsOf(res.body);
      throw new Error("Read");
    },
  });
  try {
    await source.load({ pkg: name, ...(range ? { version: range } : {}) });
  } catch (e) {
    if (got) return got;
    if (absent) return { state: "absent" };
    if ((e as Error)?.message === TOO_LARGE) return { state: "too-large" };
  }
  return { state: "failed", until: Date.now() + RETRY };
}

/** The packages of an instance, each version asked for taken once. */
export function packageStore() {
  const kept = new Map<string, Promise<Package>>();
  const sizes = new Map<string, number>();
  const trim = () => {
    let all = [...sizes.values()].reduce((a, b) => a + b, 0);
    for (const [key, size] of sizes) {
      if (all <= KEEP) return;
      all -= size;
      sizes.delete(key);
      kept.delete(key);
    }
  };
  return {
    /** The package at the newest version in `range` (a range, a version or a tag; else the latest). */
    async load(name: string, range?: string): Promise<Package> {
      const key = `${typesRegistry()} ${name}@${range ?? ""}`;
      const have = await kept.get(key);
      if (have && !(have.state === "failed" && have.until < Date.now())) return have;
      const made = import("@statewalker/webrun-modules").then((m) =>
        download(m.npmRegistrySource, name, range),
      );
      kept.set(key, made);
      made.catch(() => kept.delete(key));
      const got = await made;
      if (got.state === "here") sizes.set(key, got.size);
      trim();
      return got;
    },
  };
}
