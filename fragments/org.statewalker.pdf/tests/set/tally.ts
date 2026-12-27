// Queries asked one after the other: how long each takes, and how many find their file.

import type { Query } from "./queries.ts";

export interface Found {
  path: string;
  page?: number;
}

export interface Answer {
  queries: number;
  /** Milliseconds: the first one, the middle one, and the one that 19 of 20 are faster than. */
  first: number;
  median: number;
  slow: number;
  /** Milliseconds of a processor, for each query. */
  cpu: number;
  /** The share of the queries that find their file first, and among the first ten; and that find
   * the page too, where the answer says it. */
  top: number;
  ten: number;
  page: number;
}

export async function tally(
  queries: readonly Query[],
  ask: (query: string) => Promise<Found[]>,
  cpu: () => number,
): Promise<Answer> {
  const times: number[] = [];
  let top = 0;
  let ten = 0;
  let page = 0;
  const from = cpu();
  for (const query of queries) {
    const at = performance.now();
    const found = await ask(query.text);
    times.push(performance.now() - at);
    const right = found.map((f) => query.paths.includes(f.path));
    if (right[0]) top++;
    if (right.includes(true)) ten++;
    if (found.some((f, i) => right[i] && f.page === query.page)) page++;
  }
  const spent = cpu() - from;
  const n = Math.max(1, queries.length);
  const first = times[0] ?? 0;
  times.sort((a, b) => a - b);
  const share = (count: number) => Math.round((count / n) * 1000) / 1000;
  return {
    queries: queries.length,
    first,
    median: times[Math.floor(times.length / 2)] ?? 0,
    slow: times[Math.floor(times.length * 0.95)] ?? 0,
    cpu: (spent * 1000) / n,
    top: share(top),
    ten: share(ten),
    page: share(page),
  };
}
