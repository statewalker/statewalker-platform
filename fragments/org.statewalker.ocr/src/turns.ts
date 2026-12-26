// Whose turn it is: text is recognized for one file at a time in a process, since each takes a
// processor and much memory, and since CellB keeps one Worker by its name for all who load it, and
// ends it for all. As in org.statewalker.pdf, a turn is a time and no promise: a caller that ended
// without a word (its Durable Object reset) holds up nobody after it.

const POLL = 50;
/** Who has not looked for so long is gone. */
const GONE = 5_000;

/** When the turn taken now ends at the latest; 0 when it is free. */
let until = 0;
/** Who waits, in the order they came, and when each looked last. */
let line: { seen: number }[] = [];

/** Runs `work`, of at most `time` ms, when its turn comes; undefined when it has not after `wait`. */
export async function inTurn<T>(
  time: number,
  work: () => Promise<T>,
  wait: number,
): Promise<T | undefined> {
  const me = { seen: Date.now() };
  const end = me.seen + wait;
  line.push(me);
  for (;;) {
    me.seen = Date.now();
    line = line.filter((w) => me.seen - w.seen < GONE);
    if (me.seen >= until && line[0] === me) break;
    if (me.seen >= end) {
      line = line.filter((w) => w !== me);
      return undefined;
    }
    // busy, this one may have been dropped from the line: it comes last then
    if (!line.includes(me)) line.push(me);
    await new Promise((next) => setTimeout(next, POLL));
  }
  line.shift();
  const mine = Date.now() + time;
  until = mine;
  try {
    return await work();
  } finally {
    if (until === mine) until = 0;
  }
}
