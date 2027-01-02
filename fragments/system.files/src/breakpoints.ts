// The breakpoints of this page's member: lines of the files where a running page stops for the
// browser's debugger. An editor sets them (`breakpointGutter` of ./breakpoint-gutter.ts), a
// previewer puts them in what it runs. Kept in this browser, per runtime; every page of the
// runtime follows them.

const KEY = "sw-breakpoints";
const CHANGED = "sw-breakpoints";

/** By the runtime the address names, else by the application's ID in it (`#app=`). */
const key = () => {
  const runtime = new URLSearchParams(location.search).get("runtime");
  return `${KEY}:${runtime ?? /^#app=([\w-]+)$/.exec(location.hash)?.[1] ?? ""}`;
};

/** The lines (from 1) that have one, by the file's URI. */
export type Breakpoints = Readonly<Record<string, readonly number[]>>;

/** All there are, of every file. */
export function breakpoints(): Breakpoints {
  try {
    const kept = JSON.parse(localStorage.getItem(key()) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(kept).flatMap(([uri, lines]) =>
        Array.isArray(lines) ? [[uri, lines.filter((n) => Number.isInteger(n) && n > 0)]] : [],
      ),
    );
  } catch {
    return {}; // no storage, or not ours
  }
}

/** The lines of one file that have one, in order. */
export const breakpointsOf = (uri: string): readonly number[] => breakpoints()[uri] ?? [];

/** Sets a file's breakpoints; none takes the file out. */
export function setBreakpoints(uri: string, lines: Iterable<number>): void {
  const { [uri]: before = [], ...others } = breakpoints();
  const next = [...new Set(lines)].sort((a, b) => a - b);
  if (next.join() === before.join()) return;
  try {
    localStorage.setItem(key(), JSON.stringify(next.length ? { ...others, [uri]: next } : others));
  } catch {
    return; // no storage: none are kept
  }
  dispatchEvent(new CustomEvent(CHANGED, { detail: uri }));
}

/** Puts a breakpoint at a line, or takes it away. */
export function toggleBreakpoint(uri: string, line: number): void {
  const lines = breakpointsOf(uri);
  setBreakpoints(uri, lines.includes(line) ? lines.filter((n) => n !== line) : [...lines, line]);
}

/** Hears the file whose breakpoints changed, here or in another page ("" for any file). */
export function onBreakpoints(listener: (uri: string) => void): () => void {
  const here = (e: Event) => listener(String((e as CustomEvent).detail));
  const elsewhere = (e: StorageEvent) => {
    if (e.key === key()) listener("");
  };
  addEventListener(CHANGED, here);
  addEventListener("storage", elsewhere);
  return () => {
    removeEventListener(CHANGED, here);
    removeEventListener("storage", elsewhere);
  };
}
