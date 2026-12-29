// The breakpoints of the project's files in what the preview runs: a `debugger` statement at the
// line's first statement, in the module as it is served (the output stays as it was built). With
// the browser's developer tools open the page stops there, on the source its map shows; without
// them it goes on, and only says that the line was reached.

import { parser } from "@lezer/javascript";
import { childUri } from "@statewalker/core.sdk";
import type { Breakpoints } from "@statewalker/system.files/breakpoints";
import { mapOf, type ReadText } from "./places.js";

/** What holds statements one after another: one more can be put between them. */
const LISTS = new Set(["Script", "Block", "SwitchBody"]);
/** A declaration that only defines: a breakpoint on its first line is for what is in it. */
const DEFINES = /^(export\s+(default\s+)?)?(async\s+)?(function|class|import)\b/;

/** The statements of `code` another can be put before, in order. */
function statementsOf(code: string): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  parser.parse(code).iterate({
    enter: ({ node, name, from, to }) => {
      if (!/(Statement|Declaration)$/.test(name) || !LISTS.has(node.parent?.name ?? "")) return;
      const text = code.slice(from, from + 60);
      if (DEFINES.test(text) || /^["']/.test(text)) return;
      out.push({ from, to });
    },
  });
  return out;
}

/** Where a stop at `at` goes: the first statement that starts there or later, or the one around it
 * when no other starts in it. */
function stopAt(statements: { from: number; to: number }[], at: number): number | undefined {
  const next = statements.find((s) => s.from >= at);
  const around = statements.filter((s) => s.from < at && s.to > at).at(-1);
  if (around && (!next || next.from >= around.to)) return around.from;
  return next?.from;
}

/** `code`, the output's module `path`, with the breakpoints of the files it was built from. */
export async function withBreakpoints(
  code: string,
  read: ReadText,
  { project, output, path }: { project: string; output: string; path: string },
  breakpoints: Breakpoints,
): Promise<string> {
  if (!Object.keys(breakpoints).some((uri) => uri.startsWith(`${project}/`))) return code;
  const map = await mapOf(read, project, output, path);
  const lineStarts = [0];
  for (let i = code.indexOf("\n"); i >= 0; i = code.indexOf("\n", i + 1)) lineStarts.push(i + 1);
  // each breakpoint, and where its line starts in the module
  const wanted: { at: number; name: string }[] = [];
  const named = (uri: string, line: number) => `${uri}:${line}`;
  if (map) {
    for (const [source, uri] of map.sources.entries())
      for (const line of (uri && breakpoints[uri]) || []) {
        const later = map.mappings.filter((m) => m.source === source && m.sourceLine >= line - 1);
        const first = later.reduce<(typeof later)[number] | undefined>(
          (a, b) => (a && a.sourceLine <= b.sourceLine ? a : b),
          undefined,
        );
        if (first)
          wanted.push({
            at: (lineStarts[first.line] ?? 0) + first.column,
            name: named(uri as string, line),
          });
      }
  } else {
    const uri = childUri(project, path);
    for (const line of breakpoints[uri] ?? []) {
      const at = lineStarts[line - 1];
      if (at !== undefined) wanted.push({ at, name: named(uri, line) });
    }
  }
  if (!wanted.length) return code;
  const statements = statementsOf(code);
  const stops = wanted.flatMap(({ at, name }) => {
    const to = stopAt(statements, at);
    return to === undefined ? [] : [{ to, name }];
  });
  let out = code;
  for (const { to, name } of stops.sort((a, b) => b.to - a.to)) {
    const tells = `globalThis.dispatchEvent?.(new CustomEvent("statewalker-reached",{detail:${JSON.stringify(name)}}));debugger;`;
    out = out.slice(0, to) + tells + out.slice(to);
  }
  return out;
}
