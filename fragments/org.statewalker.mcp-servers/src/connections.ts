// A connection: what a person gives agents of an outside server. One resource of it (arguments that
// are fixed), the tools allowed on it, the fields left out of their answers, and what the policy says
// of them. What is fixed is no argument: an agent is not shown it, and can't send another value.

import type { JsonSchema } from "@statewalker/core.sdk";
import type { Choice } from "./api.js";
import type { KeptServer } from "./servers.js";
import { line, type OutsideTool } from "./tool-schema.js";

export interface KeptConnection {
  /** Random, never used again: what was allowed for a connection is no other's. */
  id: string;
  name: string;
  /** Its part of its tools' commands' ids. */
  slug: string;
  /** The tools' names at the server. */
  tools: string[];
  /** The arguments that are always sent so. */
  fixed: Record<string, unknown>;
  /** Fields left out of every answer (`hide`). */
  hidden: string[];
  reads?: Choice;
  writes?: Choice;
  /** What it answers must not get out. */
  restricted?: boolean;
  /** When it was removed: it can come back for a day. */
  removed?: number;
}

const propertiesOf = (input: JsonSchema): Record<string, unknown> =>
  (input as { properties?: Record<string, unknown> }).properties ?? {};

/** A fixed value as people read it. */
export const shown = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value);

/** Whether a tool has an argument of each of these names: one that has not is not held by them. */
export const takes = (tool: OutsideTool, names: readonly string[]): boolean =>
  names.every((name) => Object.hasOwn(propertiesOf(tool.input), name));

/** What the agent is told a tool's fixed arguments are. */
const told = (fixed: Record<string, unknown>) =>
  Object.entries(fixed)
    .map(([name, value]) => `${name} ${JSON.stringify(value)}`)
    .join(", ");

/** The tool as a connection offers it: without the arguments that are fixed, and with no others. */
function held(tool: OutsideTool, { fixed, hidden }: KeptConnection): OutsideTool {
  const names = Object.keys(fixed);
  const { required, ...input } = tool.input as { required?: string[] };
  const notes = [
    names.length ? `Always with ${told(fixed)}.` : "",
    hidden.length ? `Left out of its answers: ${hidden.join(", ")}.` : "",
  ].filter((x) => x);
  const left = Object.entries(propertiesOf(tool.input)).filter(([name]) => !names.includes(name));
  return {
    ...tool,
    description: notes.length
      ? line(`${notes.join(" ")} ${tool.description}`, 1600)
      : tool.description,
    input: names.length
      ? ({
          ...input,
          properties: Object.fromEntries(left),
          required: (required ?? []).filter((name) => !names.includes(name)),
          additionalProperties: false,
        } as JsonSchema)
      : tool.input,
  };
}

/** A server's connections that are there. */
export const connectionsOf = (server: KeptServer): KeptConnection[] =>
  (server.connections ?? []).filter((c) => c.removed === undefined);

/** A tool that agents have: the server's own, or as one of its connections offers it. */
export interface Offer {
  connection?: KeptConnection;
  tool: OutsideTool;
}

/** The tools of one connection. One that no longer takes what is fixed is left out. */
export const offersOf = (server: KeptServer, connection: KeptConnection): Offer[] =>
  server.tools
    .filter((t) => connection.tools.includes(t.name) && takes(t, Object.keys(connection.fixed)))
    .map((tool) => ({ connection, tool: held(tool, connection) }));

/** Every tool that agents have of a server: all of them until its first connection, then those of its
 * connections alone, also when the last was removed: that gives nothing back. */
export const offered = (server: KeptServer): Offer[] =>
  server.connections === undefined
    ? server.tools.map((tool) => ({ tool }))
    : connectionsOf(server).flatMap((c) => offersOf(server, c));

/** `text` as the value of the argument `name`: a number or a yes where a tool takes only that. */
export function typedValue(tools: readonly OutsideTool[], name: string, text: string): unknown {
  const types = tools.flatMap((t) => {
    const own = propertiesOf(t.input);
    return Object.hasOwn(own, name) ? [(own[name] as { type?: unknown }).type].flat() : [];
  });
  if (!types.length || types.some((t) => t === undefined || t === "string")) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Whether `path`, from the top, ends with the names of `field`. A dot may be in a name too: an answer
 * may be flat, with `author.email` as one name. */
const ends = (path: string, field: string) => path === field || path.endsWith(`.${field}`);

/** `text` without the fields of `hidden`, at any depth: `email`, or `author.email` for that of an
 * author alone. A text within it that is data itself is searched too. Undefined when `text` is no
 * object or list: nothing says where its fields are. */
export function hide(text: string, hidden: readonly string[]): string | undefined {
  const fields = hidden.map((h) => h.toLowerCase());
  const data = (said: string): object | undefined => {
    if (!/^\s*[[{]/.test(said)) return undefined;
    try {
      return JSON.parse(said);
    } catch {
      return undefined;
    }
  };
  const without = (value: unknown, path: string): unknown => {
    if (typeof value === "string") {
      const inner = data(value);
      return inner ? JSON.stringify(without(inner, path)) : value;
    }
    if (Array.isArray(value)) return value.map((v) => without(v, path));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value).flatMap(([name, v]) => {
        const at = path ? `${path}.${name.toLowerCase()}` : name.toLowerCase();
        return fields.some((f) => ends(at, f)) ? [] : [[name, without(v, at)]];
      }),
    );
  };
  const top = data(text);
  return top && JSON.stringify(without(top, ""));
}

/** In place of an answer whose hidden fields can't be told: it is not shown. */
export const HIDDEN = "hidden";
