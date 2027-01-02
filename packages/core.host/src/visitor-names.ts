// The names that are made up: those of visitors ("quiet-harbour-k3f9x2"), and those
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

const two = ([a = 0, b = 0]: Uint32Array): [string, string] => [
  FIRST[a % FIRST.length] as string,
  SECOND[b % SECOND.length] as string,
];
const random = () => crypto.getRandomValues(new Uint32Array(3));

/** Without letters and digits that are taken for one another. */
const SIGNS = "23456789abcdefghjkmnpqrstuvwxyz";
const visitor = (from: Uint32Array): string => {
  let n = from[2] ?? 0;
  let end = "";
  for (; end.length < 6; n = Math.floor(n / SIGNS.length)) end += SIGNS[n % SIGNS.length];
  return [...two(from), end].join("-");
};

/** The name that belongs to a person's key, in a browser that no server knows and on every host
 * alike: an application made under it can move to any (statewalker/statewalker-root#1376). */
export async function ownNameOf(key: string): Promise<string> {
  const text = new TextEncoder().encode(`name of ${key}`);
  const hash = new DataView(await crypto.subtle.digest("SHA-256", text));
  return visitor(new Uint32Array([0, 4, 8].map((at) => hash.getUint32(at))));
}

/** A visitor's at random, where the name of their key is taken. */
export const newName = (): string => visitor(random());

/** An application's, at random: several may have the same one. */
export function newTitle(): string {
  return two(random())
    .map((w) => `${w[0]?.toUpperCase()}${w.slice(1)}`)
    .join(" ");
}
