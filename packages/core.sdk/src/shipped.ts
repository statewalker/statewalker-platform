// Files an application ships for a fragment's server half (statewalker/statewalker-root#1088): data
// too large for its code, such as a model's tables. They are in the application's folder
// `shipped/<fragment id>/`; the build puts them where each host reads them, and nothing serves them
// as the page's. A host gives a fetcher over the whole folder, as Cloudflare's static assets
// binding is one; a fragment that declares `bindings: { shipped: true }` reads its own only.
//
// Every file is at most 25 MB (Cloudflare's limit for an asset). A host may ignore a range and
// answer the whole file, so files read in parts are best cut small.

/** The application's shipped files, by path (`/<fragment id>/<file>`): a static assets binding. */
export interface ShippedFetcher {
  fetch(input: string, init?: RequestInit): Promise<Response>;
}

/** A fragment's shipped files (`ctx.shipped`). */
export interface ShippedFiles {
  /** The file's bytes, or `length` of them from `offset`; undefined when it is not shipped. */
  read(file: string, range?: { offset: number; length: number }): Promise<Uint8Array | undefined>;
}

const FILE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/;

const given = new WeakMap<ShippedFetcher, Map<string, ShippedFiles>>();

/** `fragmentId`'s files among those `from` has: one object for the same two, whichever call or
 * instance asks, so what a server half made of its files can be kept by it (a `WeakMap`). */
export function shippedFiles(from: ShippedFetcher, fragmentId: string): ShippedFiles {
  const files = given.get(from) ?? new Map<string, ShippedFiles>();
  given.set(from, files);
  const known = files.get(fragmentId) ?? filesIn(from, fragmentId);
  files.set(fragmentId, known);
  return known;
}

const filesIn = (from: ShippedFetcher, fragmentId: string): ShippedFiles => ({
  async read(file, range) {
    if (!FILE.test(file)) throw new Error(`"${file}" is not a shipped file's path`);
    const headers: Record<string, string> = range
      ? { range: `bytes=${range.offset}-${range.offset + range.length - 1}` }
      : {};
    const res = await from.fetch(`http://shipped/${fragmentId}/${file}`, { headers });
    if (res.status === 404) {
      await res.body?.cancel();
      return undefined;
    }
    if (!res.ok) throw new Error(`${fragmentId}: the shipped file "${file}" failed: ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // a host that ignores ranges answers 200 with the whole file
    return range && res.status === 200
      ? bytes.slice(range.offset, range.offset + range.length)
      : bytes;
  },
});

const served = new Map<string, ShippedFetcher>();

/** The shipped files served at `base` (a tab's, beside its page): one fetcher per address. */
export function shippedAt(base: string): ShippedFetcher {
  const known = served.get(base) ?? {
    fetch: (input, init) => fetch(new URL(new URL(input).pathname.slice(1), base), init),
  };
  served.set(base, known);
  return known;
}
