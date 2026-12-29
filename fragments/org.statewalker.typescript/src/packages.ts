// The types of npm packages, for the language service: a package's declarations (`.d.ts`) and its
// package.json, taken from the npm registry's archive of it. One request finds the version, one
// brings the archive, so a package of hundreds of files is not hundreds of requests. They are kept
// in memory, for every program of the fragment's instance, and never stored.

import { tryReadText } from "@statewalker/webrun-files";
import type { npmRegistrySource } from "@statewalker/webrun-modules";
import { typesRegistry } from "./libs.js";

/** A package as a program has it: its declarations; or why it has none. */
export type Package =
  | { state: "here"; files: ReadonlyMap<string, string>; size: number }
  /** The registry has no package of that name. */
  | { state: "absent" }
  /** Its archive or its declarations are over the limits. */
  | { state: "too-large" }
  /** The registry was not reached, or has no such version: asked again after a while. */
  | { state: "failed"; until: number };

/** The largest archive taken, in bytes, and the most characters of one package's declarations. */
const MAX_ARCHIVE = 10_000_000;
export const MAX_DECLARATIONS = 6_000_000;
/** The most characters of declarations kept, beyond those a program uses. */
const KEEP = 24_000_000;
/** How long a registry has to answer, and how long one that did not is left alone, in ms. */
const PATIENCE = 20_000;
const RETRY = 60_000;

/** The files TypeScript reads of a package. */
export const DECLARATIONS = /(?:\.d\.(?:[^/]+\.)?[cm]?ts|(?:^|\/)package\.json)$/;

const TOO_LARGE = "too large";

/** The body of `res`, or an error once it is over the limit. */
async function bounded(res: Response): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(res.headers.get("content-length")) > MAX_ARCHIVE) {
    await res.body?.cancel();
    throw new Error(TOO_LARGE);
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const reader = res.body?.getReader(); reader; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_ARCHIVE) {
      await reader.cancel();
      throw new Error(TOO_LARGE);
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

async function download(
  sourceOf: typeof npmRegistrySource,
  name: string,
  range: string | undefined,
): Promise<Package> {
  let absent = false;
  let first = true;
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
      return res.ok ? new Response(await bounded(res)) : res;
    },
  });
  try {
    const { files } = await source.load({ pkg: name, ...(range ? { version: range } : {}) });
    const texts = new Map<string, string>();
    let size = 0;
    // an archive holds one folder: "package", which the source takes off, or, in those of
    // DefinitelyTyped, one of the package's name
    const top = (await files.exists("/package.json")) ? /^\/+/ : /^\/*[^/]+\//;
    for await (const { kind, path } of files.list("/", { recursive: true })) {
      if (kind !== "file" || !DECLARATIONS.test(path)) continue;
      const text = (await tryReadText(files, path)) ?? "";
      size += text.length;
      if (size > MAX_DECLARATIONS) return { state: "too-large" };
      texts.set(path.replace(top, ""), text);
    }
    return { state: "here", files: texts, size };
  } catch (e) {
    if (absent) return { state: "absent" };
    if ((e as Error)?.message === TOO_LARGE) return { state: "too-large" };
    return { state: "failed", until: Date.now() + RETRY };
  }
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
