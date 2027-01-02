// The names a host makes: those an open one gives its visitors ("quiet-harbour-4821"), and those
// applications have until their owner gives them another ("Quiet Harbour"). Every word is one that anybody may
// be called by.

const FIRST =
  "amber bright calm clever coral early gentle golden green happy hidden honest kind lively lucky merry misty noble polar proud quick quiet rapid royal silent silver sunny swift tidy violet warm wise".split(
    " ",
  );
const SECOND =
  "badger beacon birch bridge brook canyon cedar cloud comet coast dolphin falcon field forest garden harbour heron island lake lantern maple meadow mountain otter pebble pine river robin sparrow summit valley willow".split(
    " ",
  );

const two = (): [string, string, number] => {
  const [a = 0, b = 0, n = 0] = crypto.getRandomValues(new Uint32Array(3));
  return [FIRST[a % FIRST.length] as string, SECOND[b % SECOND.length] as string, n];
};

/** A visitor's, at random: the host looks whether it is free. */
export function newName(): string {
  const [first, second, n] = two();
  return `${first}-${second}-${String(n % 10_000).padStart(4, "0")}`;
}

/** An application's, at random: several may have the same one. */
export function newTitle(): string {
  const [first, second] = two();
  return [first, second].map((w) => `${w[0]?.toUpperCase()}${w.slice(1)}`).join(" ");
}
