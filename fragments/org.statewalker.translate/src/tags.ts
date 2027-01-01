// Where the tags of a text close.

/** Finds the `</name>` from a place on; -1 when there is none. The text is read once for all of its
 * tags: one may open thousands and close none. */
export function closer(text: string): (name: string, from: number) => number {
  let places: Map<string, number[]> | undefined;
  return (name, from) => {
    if (!places) {
      places = new Map();
      for (const its of text.matchAll(/<\/([^<>\s/]+)>/g)) {
        const key = (its[1] as string).toLowerCase();
        const at = places.get(key);
        if (at) at.push(its.index);
        else places.set(key, [its.index]);
      }
    }
    const all = places.get(name.toLowerCase()) ?? [];
    let [low, high] = [0, all.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((all[middle] as number) < from) low = middle + 1;
      else high = middle;
    }
    return all[low] ?? -1;
  };
}
