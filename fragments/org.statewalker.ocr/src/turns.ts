// Whose turn it is. A Worker takes a processor and much memory, so a process runs a few at a time;
// and CellB keeps one Worker by its name for all who load it, and ends it for all, so each that runs
// has a name of its own: its place. As in org.statewalker.pdf, a turn is a time and no promise: a
// caller that ended without a word (its Durable Object reset) holds up nobody after it.

const POLL = 25;
/** Who has not looked for so long is gone. */
const GONE = 5_000;

/** Takes a turn: runs `work`, of at most `time` ms, when a place of the first `size` is free, and
 * gives it the place; undefined when none was after `wait`. */
export type Turns = <T>(
  size: number,
  time: number,
  work: (place: number) => Promise<T>,
  wait: number,
) => Promise<T | undefined>;

export function turns(): Turns {
  /** When the turn at each place ends at the latest; 0 when it is free. */
  const until: number[] = [];
  /** Who waits, in the order they came, and when each looked last. */
  let line: { seen: number }[] = [];
  return async (size, time, work, wait) => {
    const me = { seen: Date.now() };
    const end = me.seen + wait;
    line.push(me);
    let place = -1;
    for (;;) {
      me.seen = Date.now();
      line = line.filter((w) => me.seen - w.seen < GONE);
      if (line[0] === me) {
        place = Array.from({ length: size }, (_, i) => i).findIndex(
          (i) => me.seen >= (until[i] ?? 0),
        );
        if (place >= 0) break;
      }
      if (me.seen >= end) {
        line = line.filter((w) => w !== me);
        return undefined;
      }
      // held up, this one may have been dropped from the line: it comes last then
      if (!line.includes(me)) line.push(me);
      await new Promise((next) => setTimeout(next, POLL));
    }
    line.shift();
    const mine = Date.now() + time;
    until[place] = mine;
    try {
      return await work(place);
    } finally {
      if (until[place] === mine) until[place] = 0;
    }
  };
}
