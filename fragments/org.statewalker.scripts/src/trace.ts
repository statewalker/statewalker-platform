// An error thrown in a bundle, told by its places in the source: the frames of its stack that are
// in the bundle, each traced through the bundle's source map to a file of the project or a package.

import { originalPositionFor, TraceMap } from "@jridgewell/trace-mapping";
import type { RunError } from "./api.js";

/** The source of a bundle's file id: `~/src/a.ts` is the project's `src/a.ts`. */
const sourceOf = (id: string) => {
  const path = id.replace(/^webrun:/, "");
  return path.startsWith("~/") ? { path: path.slice(2), own: true } : { path, own: false };
};

/** The error `thrown` by the module `module`, whose source map is `map` (JSON). */
export function traced(
  thrown: { name?: string; message: string; stack?: string },
  module: string,
  map: string,
): RunError {
  const { name, message, stack = "" } = thrown;
  const error: RunError = {
    message: name && name !== "Error" ? `${name}: ${message}` : message,
  };
  const frame = new RegExp(`(?:^|[/\\s(])${module.replaceAll(".", "\\.")}[^\\s:)]*:(\\d+):(\\d+)`);
  let traces: TraceMap | undefined;
  const frames: string[] = [];
  for (const line of stack.split("\n")) {
    const at = frame.exec(line);
    if (!at) continue;
    traces ??= new TraceMap(map);
    const from = originalPositionFor(traces, { line: Number(at[1]), column: Number(at[2]) - 1 });
    if (!from.source) continue;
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
