// The names an open host gives its visitors: "quiet-harbour-4821". Every word is one that anybody may
// be called by.

const FIRST =
  "amber bright calm clever coral early gentle golden green happy hidden honest kind lively lucky merry misty noble polar proud quick quiet rapid royal silent silver sunny swift tidy violet warm wise".split(
    " ",
  );
const SECOND =
  "badger beacon birch bridge brook canyon cedar cloud comet coast dolphin falcon field forest garden harbour heron island lake lantern maple meadow mountain otter pebble pine river robin sparrow summit valley willow".split(
    " ",
  );

/** One of them, at random: the host looks whether it is free. */
export function newName(): string {
  const [a = 0, b = 0, n = 0] = crypto.getRandomValues(new Uint32Array(3));
  const number = String(n % 10_000).padStart(4, "0");
  return `${FIRST[a % FIRST.length]}-${SECOND[b % SECOND.length]}-${number}`;
}
