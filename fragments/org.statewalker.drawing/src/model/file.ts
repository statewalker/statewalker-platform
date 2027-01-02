// A drawing's file: one object a line, so that changes of two objects are changes of two lines. A
// first line may say that it is a drawing. Lines that nobody changes stay as they were written.

import { type Schema, validate } from "@statewalker/core.sdk/schema";
import { StyleSchema } from "../api.js";
import { KINDS } from "./kinds.js";
import { type Matrix, SAME } from "./matrix.js";
import type { Node } from "./scene.js";

/** The first line of a file made here. */
export const HEAD = '{"drawing":1}';

/** What a file has besides its objects. */
export interface Frame {
  head?: string;
  /** What ends a line, and whether the last one has it. */
  end: string;
  last: boolean;
}
export const FRAME: Frame = { head: HEAD, end: "\n", last: true };

/** Why a file can't be read, and where. */
export class Unread extends Error {
  constructor(
    readonly line: number,
    reason: string,
  ) {
    super(reason);
  }
}

const isText = (value: unknown): value is string => typeof value === "string";
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** An object as its line says it: what is missing is as nobody said anything. */
export function nodeOf(line: string): Node {
  return complete(JSON.parse(line));
}
function complete({ id, kind, parent, order, m, style, props, ...more }: Record<string, unknown>) {
  const isMatrix = Array.isArray(m) && m.length === 6 && m.every(Number.isFinite);
  return {
    id,
    kind,
    parent: isText(parent) ? parent : null,
    order: isText(order) ? order : "",
    m: isMatrix ? (m as unknown as Matrix) : SAME,
    ...more,
    ...(isObject(style) && { style }),
    props: isObject(props) ? props : {},
  } as Node;
}

/** The line of an object, always in one order. */
export function lineOf({ id, kind, parent, order, m, props, drawn, ...more }: Node): string {
  return JSON.stringify({ id, kind, parent, order, m, ...more, props, drawn });
}

export interface Read {
  frame: Frame;
  /** Each object's line, in the order of the file. */
  lines: Map<string, string>;
}

/** What of an object can't be drawn, and would fail whoever works it out. */
function problemOf({ kind, style, props = {} }: Record<string, unknown>): string | undefined {
  const check = (name: string, schema: Schema, value: unknown) => {
    const [problem] = validate(schema, value);
    return problem && `${name}${problem.at}: ${problem.message}`;
  };
  const own = Object.hasOwn(KINDS, kind as string) ? KINDS[kind as string] : undefined;
  return (
    (style === undefined ? undefined : check("style", StyleSchema, style)) ??
    (own && check("props", own.props, props))
  );
}

export function read(text: string): Read {
  const end = /\r?\n/.exec(text)?.[0] ?? "\n";
  const frame: Frame = { end, last: !text || text.endsWith("\n") };
  const lines = new Map<string, string>();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let said: unknown;
    try {
      said = JSON.parse(line);
    } catch (e) {
      throw new Unread(i + 1, (e as Error).message);
    }
    if (!isObject(said)) throw new Unread(i + 1, "no JSON object");
    if (i === 0 && said.drawing !== undefined) {
      if (said.drawing !== 1) throw new Unread(1, "made by a newer version");
      frame.head = line;
      continue;
    }
    const { id, kind } = said;
    if (!isText(id) || !id) throw new Unread(i + 1, "the object has no id");
    if (!isText(kind)) throw new Unread(i + 1, "the object has no kind");
    if (lines.has(id)) throw new Unread(i + 1, `two objects with the id "${id}"`);
    const its = problemOf(said);
    if (its) throw new Unread(i + 1, its);
    lines.set(id, line);
  }
  return { frame, lines };
}

export function written({ head, end, last }: Frame, lines: readonly string[]): string {
  const all = head === undefined ? [...lines] : [head, ...lines];
  return all.join(end) + (last && all.length ? end : "");
}
