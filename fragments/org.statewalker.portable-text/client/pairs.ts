/** The longest list of pairs [i, j] in order where `a[i]` is `b[j]`. */
export function pairs(a: readonly string[], b: readonly string[]): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  const most = Math.min(a.length, b.length) - start;
  while (end < most && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [n, m] = [a.length - start - end, b.length - start - end];
  const longest = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  const at = (i: number, j: number) => longest[i]?.[j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      (longest[i] as Uint32Array)[j] =
        a[start + i] === b[start + j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const found: [number, number][] = Array.from({ length: start }, (_, i) => [i, i]);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[start + i] === b[start + j]) found.push([start + i++, start + j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  for (let k = end; k > 0; k--) found.push([a.length - k, b.length - k]);
  return found;
}

/** The runs between the pairs, each of what only `a` and only `b` have. */
export function gaps(found: readonly [number, number][], n: number, m: number) {
  const out: { a: number[]; b: number[] }[] = [];
  let [i, j] = [0, 0];
  for (const [toA, toB] of [...found, [n, m] as const]) {
    const range = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, k) => from + k);
    if (toA > i || toB > j) out.push({ a: range(i, toA), b: range(j, toB) });
    [i, j] = [toA + 1, toB + 1];
  }
  return out;
}
