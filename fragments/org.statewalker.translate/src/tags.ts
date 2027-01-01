// Where the tags of a text close.

/** Finds the `</name>` from a place on; -1 when there is none. A text may open one tag thousands of
 * times and close none: where no more follow is looked for once. */
export function closer(text: string): (name: string, from: number) => number {
  // other letters than these may change their number when they are written small
  let small: string | undefined;
  const last = new Map<string, number>();
  return (name, from) => {
    small ??= text.replace(/[A-Z]+/g, (its) => its.toLowerCase());
    const close = `</${name.toLowerCase()}>`;
    let end = last.get(close);
    if (end === undefined) {
      end = small.lastIndexOf(close);
      last.set(close, end);
    }
    return end < from ? -1 : small.indexOf(close, from);
  };
}
