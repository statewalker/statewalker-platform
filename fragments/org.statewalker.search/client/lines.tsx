// The lines that a pattern matches, file by file, what matches in each marked; each opens its file
// there. Drawn in the search view, and where a call of `search-pattern` shows its answer.

import { openFile, useModel } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import type { ReactNode } from "react";
import type { LineFound } from "../src/api.js";
import { fill, foundAs, type Labels, placeOf } from "./shared.js";

/** `text` without the spaces around it, each part that `pattern` matches marked. */
export function marked(text: string, pattern: RegExp | undefined): ReactNode[] {
  const parts: ReactNode[] = [];
  let from = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  for (const { index, 0: match } of pattern ? text.matchAll(pattern) : []) {
    const start = Math.max(index, from);
    const stop = Math.min(index + match.length, end);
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
                            ...foundAs(regexp, text),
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
                        {marked(text, regexp)}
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
