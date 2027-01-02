// Whose turn it is: one call works at a time in a process, since each may take a processor and much
// memory. As in org.statewalker.pdf, a turn is a time and no promise: a caller that ended without a
// word (its Durable Object reset) holds up nobody after it.

/** How long one waits, and how many wait in all. */
export const WAITING = { time: 60_000, all: 8 };
const POLL = 50;

/** When the turn taken now ends at the latest; 0 when it is free. */
let until = 0;
let waiting: { until: number }[] = [];

/** Runs `work`, of at most `time` ms, when its turn comes; undefined when it does not. */
export async function inTurn<T>(
  time: number,
  work: () => Promise<T>,
  limits = WAITING,
): Promise<T | undefined> {
  const me = { until: Date.now() + limits.time };
  waiting = waiting.filter((w) => w.until > Date.now());
  if (waiting.length >= limits.all) return undefined;
  waiting.push(me);
  // the first in the line goes first
  while (Date.now() < until || waiting.find((w) => w.until > Date.now()) !== me) {
    if (Date.now() >= me.until) return undefined;
    await new Promise((next) => setTimeout(next, POLL));
  }
  waiting = waiting.filter((w) => w !== me);
  const mine = Date.now() + time;
  until = mine;
  try {
    return await work();
  } finally {
    if (until === mine) until = 0;
  }
}
