// Whose turn it is: PDFs are read one at a time in a process, since each may take a processor and
// much memory. A turn is a time and no promise: a caller's end (its Durable Object reset, its
// fragment removed) then holds up nobody after it, on Cloudflare and workerd too, where a
// promise of a call that ended never settles.

/** How long one waits for a turn, how many wait in all, and how many for one owner. */
export const WAITING = { time: 30_000, all: 8, each: 2 };

const POLL = 50;

/** When the turn taken now ends at the latest; 0 when it is free. */
let until = 0;
/** Who waits, each until it gives up: also when its caller ended without a word. */
let waiting: { owner: string; until: number }[] = [];

/** Runs `work`, of at most `time` ms, for `owner` (an app runtime) when its turn comes; undefined
 * when too many wait, or it has waited too long. */
export async function inTurn<T>(
  owner: string,
  time: number,
  work: () => Promise<T>,
  limits = WAITING,
): Promise<T | undefined> {
  waiting = waiting.filter((w) => w.until > Date.now());
  if (Date.now() < until || waiting.length) {
    const its = waiting.filter((w) => w.owner === owner).length;
    if (its >= limits.each || waiting.length >= limits.all) return undefined;
    const me = { owner, until: Date.now() + limits.time };
    waiting.push(me);
    // the first in the line goes first
    while (Date.now() < until || waiting.find((w) => w.until > Date.now()) !== me) {
      if (Date.now() >= me.until) return undefined;
      await new Promise((next) => setTimeout(next, POLL));
    }
    waiting = waiting.filter((w) => w !== me);
  }
  const mine = Date.now() + time;
  until = mine;
  try {
    return await work();
  } finally {
    if (until === mine) until = 0;
  }
}
