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

/** The error `thrown` by the module `module`, whose source map is `map` (JSON). */
export function traced(
  thrown: NonNullable<Outcome["error"]>,
  module: string,
  map: string,
): RunError {
  const { name, placed } = thrown;
  // short already, unless the error is the host's or the script changed its Worker
  const message = thrown.message.slice(0, MAX_LINE + 1);
  const stack = (thrown.stack ?? "").slice(0, MAX_STACK);
  const error: RunError = {
    message: name && name !== "Error" ? `${name}: ${message}` : message,
  };
  const frame = new RegExp(`(?:^|[/\\s(@])${module.replaceAll(".", "\\.")}[^\\s:)]*:(\\d+):(\\d+)`);
  // a host may put lines of its own before the module
  const first = placed && frame.exec(placed.stack ?? "")?.[1];
  const before = first ? Number(first) - placed.line : 0;
  let traces: TraceMap | undefined;
  const frames: string[] = [];
  for (const line of stack.split("\n")) {
    const at = frame.exec(line);
    if (!at) continue;
    traces ??= new TraceMap(map);
    const from = originalPositionFor(traces, {
      line: Number(at[1]) - before,
      column: Number(at[2]) - 1,
    });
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
