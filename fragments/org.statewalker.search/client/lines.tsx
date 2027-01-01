// The lines that a pattern matches, file by file, what matches in each marked; each opens its file
// there. Drawn in the search view, and where a call of `search-pattern` shows its answer.

import { openFile, useModel } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import type { ReactNode } from "react";
import type { LineFound } from "../src/api.js";
import { fill, foundAs, type Labels, placeOf, readyPatterns } from "./shared.js";

/** `text` without the spaces around it, each part that `pattern` matches marked. */
export function marked(
  text: string,
  pattern: RegExp | undefined,
  /** Marks the whole of what a match is a piece of. */
  whole = false,
): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  for (const { index, 0: match } of pattern ? text.matchAll(pattern) : []) {
    const [first, last] = whole
      ? wholeOf(text, index, index + match.length)
      : [index, index + match.length];
    const start = Math.max(first, from);
    const stop = Math.min(last, end);
    if (stop <= start) continue;
    parts.push(
      text.slice(from, start),
      <mark key={start} className="rounded-xs bg-primary/20 text-foreground">
        {text.slice(start, stop)}
      </mark>,
    );
    from = stop;
  }
  return [...parts, text.slice(from, end)];
}

/** What finds again in a document the whole of each match in `text`. */
export function wholes(text: string, pattern: RegExp | undefined): RegExp | undefined {
  const all = [...(pattern ? text.matchAll(pattern) : [])].map(({ index, 0: match }) =>
    text
      .slice(...wholeOf(text, index, index + match.length))
      .replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"),
  );
  return all.length ? new RegExp([...new Set(all)].join("|"), pattern?.flags) : pattern;
}

/** What of a word, a number or an address goes on from one character to the next: "14" of "14 March",
 * "200" after "3 " in "3 200 €", "." in "bob.m@example.org". */
const GOES_ON = /^(?:[\p{L}\p{N}]{2}|[\p{L}\p{N}][.,/@_-]|[.,/@_-][\p{L}\p{N}])$/u;
function wholeOf(text: string, start: number, stop: number): [number, number] {
  const on = (at: number) => at > 0 && GOES_ON.test(text.slice(at - 1, at + 1));
  // a space is inside a number only when three digits follow
  const spaced = (at: number) => /^\d[ \u00a0\u202f]\d{3}(?!\d)/.test(text.slice(at - 1, at + 5));
  let [first, last] = [start, stop];
  while (first > 0) {
    if (spaced(first - 1)) first -= 2;
    else if (on(first)) first--;
    else break;
  }
  while (on(last)) last++;
  // a full stop or a comma after it is the sentence's
  while (last > stop && /[.,/@_-]/.test(text[last - 1] ?? "")) last--;
  return [first, last];
}

/** The pattern that found the lines: one that the search took. */
function regexpOf(pattern: string, matchCase: boolean): RegExp | undefined {
  try {
    return new RegExp(pattern, matchCase ? "g" : "gi");
  } catch {
    return undefined;
  }
}

export function Lines({
  lines,
  partial,
  pattern,
  matchCase,
  labels,
  reader,
}: {
  lines: LineFound[];
  /** There may be others. */
  partial: boolean;
  pattern: string;
  matchCase: boolean;
  labels: Labels;
  reader: boolean;
}) {
  const several = new Set(lines.map((l) => l.project)).size > 1;
  const regexp = regexpOf(pattern, matchCase);
  const ready = Object.values(readyPatterns(document.documentElement.lang)).includes(pattern);
  // a file's lines follow one another
  const files: LineFound[][] = [];
  for (const line of lines) {
    const last = files.at(-1);
    if (last?.[0]?.uri === line.uri) last.push(line);
    else files.push([line]);
  }
  return (
    <div className="flex flex-col gap-2">
      {partial && <p className="text-sm text-muted-foreground">{labels.mayBeMore}</p>}
      {!lines.length && !partial && <p className="text-sm text-muted-foreground">{labels.none}</p>}
      {files.map((its) => {
        const { uri, path } = its[0] as LineFound;
        return (
          <section key={uri} aria-label={path}>
            <h3 className="truncate px-2 text-sm font-medium" title={uri}>
              {/* the project only where the lines are of several */}
              {several ? uri.replace(/^resource:\/\//, "") : path}
            </h3>
            <ul className="flex flex-col">
              {its.map((found, i) => {
                const { line, key, text } = found;
                const at = line === undefined ? placeOf(found, labels).join(" ") : String(line);
                const said = line === undefined ? at : fill(labels.line, { line });
                return (
                  // two lines of a page or a sheet may be the same
                  <li key={`${line ?? key}#${i}`}>
                    <button
                      type="button"
                      // no editor opens for a member who only reads
                      disabled={reader}
                      className="flex w-full min-w-0 items-baseline gap-2 rounded-md px-2 py-0.5 text-start enabled:hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                      aria-label={`${labels.open} ${path}${said ? `, ${said}` : ""}: ${text.trim()}`}
                      onClick={(e) =>
                        void openFile(uri, {
                          place: {
                            ...found,
                            section: key,
                            ...foundAs(ready ? wholes(text, regexp) : regexp, text),
                            ...(line === undefined ? {} : { startLine: line, endLine: line }),
                          },
                          newTab: e.ctrlKey || e.metaKey,
                        })
                      }
                    >
                      <span className="min-w-8 shrink-0 text-end text-xs tabular-nums text-muted-foreground">
                        {at}
                      </span>
                      <span className="line-clamp-3 min-w-0 whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]">
                        {marked(text, regexp, ready)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** What a search by pattern answered, where a call shows it. */
export function SearchLines({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const args = (model.args ?? {}) as { pattern?: string; ignoreCase?: boolean };
  const result = (model.result ?? {}) as { lines?: LineFound[]; partial?: boolean };
  return (
    <Lines
      lines={result.lines ?? []}
      partial={result.partial === true}
      pattern={args.pattern ?? ""}
      matchCase={!args.ignoreCase}
      labels={(model.labels ?? {}) as Labels}
      reader={model.reader === true}
    />
  );
}
