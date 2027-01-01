// Pages as people write them: "3, 1-2, 8-". A range may go backwards ("5-1") and may leave out its
// end: "8-" goes to the last page, "-3" starts at the first.

import { Refused } from "./job.js";

const RANGE = /^(\d*)\s*[-–—]\s*(\d*)$/;

/** The ranges of a list, each as its pages from 1, in the order written. */
export function rangesOf(list: string, count: number, most: number): number[][] {
  let size = 0;
  const pageOf = (written: string) => {
    const page = Number(written);
    if (page < 1 || page > count) throw new Refused("no-page", { page: written, count });
    return page;
  };
  const ranges = list
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      if (/^\d+$/.test(part)) return [pageOf(part)];
      const [, from, to] = RANGE.exec(part) ?? [];
      if (from === undefined || to === undefined || !(from || to))
        throw new Refused("bad-pages", { pages: part });
      const first = from ? pageOf(from) : 1;
      const last = to ? pageOf(to) : count;
      const pages: number[] = [];
      const step = first <= last ? 1 : -1;
      for (let page = first; page !== last + step; page += step) pages.push(page);
      size += pages.length;
      if (size > most) throw new Refused("too-large");
      return pages;
    });
  if (!ranges.length) throw new Refused("bad-pages", { pages: list });
  return ranges;
}

export const pagesIn = (list: string, count: number, most: number) =>
  rangesOf(list, count, most).flat();

/** Pages as they are written the shortest: "1-3, 7". */
export function written(pages: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; ) {
    const first = pages[i] as number;
    let end = i;
    while (pages[end + 1] === (pages[end] as number) + 1) end++;
    parts.push(end === i ? String(first) : `${first}-${pages[end]}`);
    i = end + 1;
  }
  return parts.join(", ");
}
