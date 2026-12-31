// An error thrown in a bundle, told by its places in the source: the frames of its stack that are
// in the bundle, each traced through the bundle's source map to a file of the project or a package.

import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import { MAX_LINE, type RunError } from "./api.js";
import { MAX_STACK, type Outcome } from "./harness.js";

/** The source of a bundle's file id: `~/src/a.ts` is the project's `src/a.ts`. */
const sourceOf = (id: string) => {
  const path = id.replace(/^webrun:/, "");
  return path.startsWith("~/") ? { path: path.slice(2), own: true } : { path, own: false };
};

/** A frame of a stack: the file's name and its place there. */
const FRAME = /(?:^|[/\s(@])([^\s/()@]+):(\d+):(\d+)/;

/** A frame in the file `file`. */
const frameOf = (file: string) =>
  new RegExp(`(?:^|[/\\s(@])${file.replaceAll(".", "\\.")}[^\\s:)]*:(\\d+):(\\d+)`);

/** Whether the host ran the module `module` within a bundle of its own (CellB on a server's process):
 * the stacks then name that bundle, whose lines are others. */
export const rebundledBy = (
  { placed }: NonNullable<Outcome["error"]>,
  module: string,
): string | undefined => {
  const stack = placed?.stack ?? "";
  return frameOf(module).test(stack) ? undefined : FRAME.exec(stack)?.[1];
};

/** A module bundled again as such a host does it: the source map of that bundle (JSON), whose sources
 * are the module's own lines, and the lines there of the two places that `placed` tells: in the
 * functions, which come first, and at the end of the rest. */
export interface Again {
  map: string;
  functions: number;
  end: number;
}

/** The error `thrown` by the module `module`, whose source map is `map` (JSON); `again`: for a host
 * that ran it within a bundle of its own. */
export function traced(
  thrown: NonNullable<Outcome["error"]>,
  module: string,
  map: string,
  again?: Again,
): RunError {
  const { name, placed } = thrown;
  // short already, unless the error is the host's or the script changed its Worker
  const message = thrown.message.slice(0, MAX_LINE + 1);
  const stack = (thrown.stack ?? "").slice(0, MAX_STACK);
  const error: RunError = {
    message: name && name !== "Error" ? `${name}: ${message}` : message,
  };
  const within = again && rebundledBy(thrown, module);
  const frame = frameOf(within || module);
  // where the host has the two places: the lines it put before each
  const [inFunctions = 0, atEnd = 0] = (placed?.stack ?? "")
    .split("\n")
    .flatMap((line) => frame.exec(line)?.[1] ?? [])
    .map(Number);
  const before = placed && inFunctions ? inFunctions - placed.line : 0;
  const outer = within ? new TraceMap(again.map) : undefined;
  /** The place in the module of one in the stack. */
  const inModule = (line: number, column: number) => {
    if (!outer || !again) return { line: line - before, column };
    const at = line - (line > inFunctions ? atEnd - again.end : inFunctions - again.functions);
    if (at < 1 || at >= again.end) return undefined;
    const from = originalPositionFor(outer, { line: at, column });
    return from.source?.endsWith(module) ? { line: from.line, column: from.column } : undefined;
  };
  let traces: TraceMap | undefined;
  const frames: string[] = [];
  for (const line of stack.split("\n")) {
    const at = frame.exec(line);
    if (!at) continue;
    traces ??= new TraceMap(map);
    const here = inModule(Number(at[1]), Number(at[2]) - 1);
    const from = here && originalPositionFor(traces, here);
    if (!from?.source) continue;
    const source = sourceOf(from.source);
    const column = from.column + 1;
    if (source.own && error.path === undefined)
      Object.assign(error, { path: source.path, line: from.line, column });
    const caller = /^\s*at (?:async )?(.+?) \(/.exec(line)?.[1];
    const place = `${source.path}:${from.line}:${column}`;
    frames.push(caller ? `at ${caller} (${place})` : `at ${place}`);
  }
  if (frames.length) error.stack = frames.join("\n");
  return error;
}
