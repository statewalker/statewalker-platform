// The `list` of webrun-files-rpc over a storage that reads a folder whole: its page server starts
// the listing again for each page, so a folder of 5 000 files, in pages of 256, was read 20 times.
// Here the listing that a page broke off goes on with the next one; a storage that takes long gives
// the page what it has, since a call that lasts is given up (PageFilesHub, 30 s).

import { comparePaths, type FileInfo, type FilesApi } from "@statewalker/webrun-files";

/** The entries asked for, and answered, at once. */
export const LIST_PAGE = 2000;
/** What a storage that is slow to tell the files' sizes may be asked: the entries soon, `size` and
 * `lastModified` left out where they are not known yet. Others ignore it. */
export interface NamesFirst {
  namesFirst?: boolean;
}

/** A page with something in it is answered after so long at the latest (ms). */
const ANSWER = 5000;
/** A listing that broke off waits this long for its next page (ms), and so many wait at most. */
const KEPT_MS = 10_000;
const MAX_KEPT = 16;

interface Kept {
  entries: AsyncIterator<FileInfo>;
  /** Asked already: the first of the next page. */
  next: Promise<IteratorResult<FileInfo>>;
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
    options: { recursive?: boolean; after?: string; limit?: number } & NamesFirst = {},
  ): Promise<{ entries: FileInfo[]; more: boolean }> => {
    const { after } = options;
    const recursive = !!options.recursive;
    const first = options.namesFirst ? { namesFirst: true } : {};
    const asked = Math.floor(Number(options.limit) || LIST_PAGE);
    const limit = Math.max(1, Math.min(LIST_PAGE, asked));
    const keyOf = (last: string) => JSON.stringify([path, recursive, !!options.namesFirst, last]);
    for (const [key, { at }] of kept) if (now() - at > KEPT_MS) drop(key);
    const before = after === undefined ? undefined : kept.get(keyOf(after));
    // whoever asks for the same page at the same time lists anew
    if (after !== undefined) kept.delete(keyOf(after));
    const source =
      before?.entries ??
      files
        .list(path, { recursive, ...first, ...(after === undefined ? {} : { after }) })
        [Symbol.asyncIterator]();
    const entries: FileInfo[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<undefined>((done) => {
      timer = setTimeout(() => done(undefined), ANSWER);
    });
    try {
      for (let next = before?.next; ; next = undefined) {
        next ??= source.next();
        const full = entries.length >= limit;
        const answer = await (entries.length && !full ? Promise.race([next, late]) : next);
        if (answer?.done) return { entries, more: false };
        // a storage that ignores `after` must not make pages repeat
        if (answer && after !== undefined && comparePaths(answer.value.path, after) <= 0) continue;
        if (answer && !full) {
          entries.push({ ...answer.value });
          continue;
        }
        // (failed, it fails the next page)
        next.catch(() => {});
        const key = keyOf((entries.at(-1) as FileInfo).path);
        if (kept.has(key)) drop(key);
        kept.set(key, { entries: source, next, at: now() });
        if (kept.size > MAX_KEPT) drop(kept.keys().next().value as string);
        return { entries, more: true };
      }
    } finally {
      clearTimeout(timer);
    }
  };
}
