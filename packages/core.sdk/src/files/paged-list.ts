// The `list` of webrun-files-rpc over a storage that reads a folder whole: its page server starts
// the listing again for each page, so a folder of 5 000 files, in pages of 256, was read 20 times.
// Here the listing that a page broke off goes on with the next one.

import { comparePaths, type FileInfo, type FilesApi } from "@statewalker/webrun-files";

/** The entries asked for, and answered, at once. */
export const LIST_PAGE = 2000;
/** A listing that broke off waits this long for its next page (ms), and so many wait at most. */
const KEPT_MS = 10_000;
const MAX_KEPT = 16;

interface Kept {
  entries: AsyncIterator<FileInfo>;
  /** Read already: the first of the next page. */
  next: FileInfo;
  at: number;
}

/** `FilesRpc.list` over `files`. */
export function pagedList(files: FilesApi, now: () => number = Date.now) {
  const kept = new Map<string, Kept>();
  const drop = (key: string) => {
    void Promise.resolve(kept.get(key)?.entries.return?.()).catch(() => {});
    kept.delete(key);
  };
  return async (
    path: string,
    options: { recursive?: boolean; after?: string; limit?: number } = {},
  ): Promise<{ entries: FileInfo[]; more: boolean }> => {
    const { after } = options;
    const recursive = !!options.recursive;
    const asked = Math.floor(Number(options.limit) || LIST_PAGE);
    const limit = Math.max(1, Math.min(LIST_PAGE, asked));
    const keyOf = (last: string) => JSON.stringify([path, recursive, last]);
    for (const [key, { at }] of kept) if (now() - at > KEPT_MS) drop(key);
    const before = after === undefined ? undefined : kept.get(keyOf(after));
    // whoever asks for the same page at the same time lists anew
    if (after !== undefined) kept.delete(keyOf(after));
    const source =
      before?.entries ??
      files
        .list(path, { recursive, ...(after === undefined ? {} : { after }) })
        [Symbol.asyncIterator]();
    const entries: FileInfo[] = before ? [{ ...before.next }] : [];
    for (;;) {
      const { done, value } = await source.next();
      if (done) return { entries, more: false };
      // a storage that ignores `after` must not make pages repeat
      if (after !== undefined && comparePaths(value.path, after) <= 0) continue;
      if (entries.length < limit) {
        entries.push({ ...value });
        continue;
      }
      const key = keyOf((entries.at(-1) as FileInfo).path);
      if (kept.has(key)) drop(key);
      kept.set(key, { entries: source, next: value, at: now() });
      if (kept.size > MAX_KEPT) drop(kept.keys().next().value as string);
      return { entries, more: true };
    }
  };
}
