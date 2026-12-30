// The tools an outside server lists, as this application keeps them: only what is needed to call
// them, within limits, since a server may say anything. An argument schema keeps the keywords that
// describe and bound values; what costs an unknown time to check (a pattern) and what refers to
// elsewhere is left out, a local `$ref` is written in its place.

import type { JsonSchema } from "@statewalker/core.sdk";
import { MAX_TOOLS } from "./api.js";

/** A tool as it is kept. `key`: its part of its command's id. */
export interface OutsideTool {
  key: string;
  name: string;
  title: string;
  description: string;
  reads: boolean;
  input: JsonSchema;
}

/** The parts of a listed tool that are read. */
interface Listed {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: { title?: string; readOnlyHint?: boolean };
}

const MAX_NODES = 500;
const MAX_DEPTH = 12;
const MAX_SCHEMA = 16_000;
const MAX_VALUE = 2000;

/** One line of text of at most `most` characters, without control or invisible characters. */
export const line = (text: unknown, most: number): string => {
  const said = String(text ?? "")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  return said.length > most ? `${said.slice(0, most - 1)}…` : said;
};

/** `text` as a part of a command's id: `Read_Wiki` is `read-wiki`. */
export const slug = (text: string, most = 48): string =>
  text
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, most)
    .replace(/-+$/, "");

/** `name`, or `name-2`, `name-3`…: the first that `taken` does not hold. */
export function unique(name: string, taken: ReadonlySet<string>): string {
  let own = name;
  for (let i = 2; taken.has(own); i++) own = `${name}-${i}`;
  return own;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

/** The names of arguments every model provider takes. One that does not fit has the provider refuse
 * the whole turn, whichever tool it is about. */
const NAME = /^[A-Za-z0-9_.-]{1,64}$/;
/** What they do not take at the top of a tool's arguments. */
const NOT_AT_ROOT = ["anyOf", "oneOf", "allOf", "enum", "const", "not"];

const TYPES = ["string", "number", "integer", "boolean", "object", "array", "null"];
const COUNTS = ["minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties"];
const NUMBERS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"];

/** `schema` with the known keywords only. */
export function cleanSchema(schema: unknown): JsonSchema {
  let nodes = 0;
  const target = (ref: unknown): unknown => {
    if (typeof ref !== "string" || !/^#(\/|$)/.test(ref)) return undefined;
    let at: unknown = schema;
    for (const step of ref.split("/").slice(1)) {
      let name = step;
      try {
        name = decodeURIComponent(step);
      } catch {}
      name = name.replaceAll("~1", "/").replaceAll("~0", "~");
      at =
        isObject(at) || Array.isArray(at)
          ? Object.entries(at).find(([k]) => k === name)?.[1]
          : undefined;
    }
    return at;
  };
  const small = (value: unknown) => (JSON.stringify(value)?.length ?? MAX_VALUE + 1) <= MAX_VALUE;
  const clean = (given: unknown, depth: number, refs: readonly string[]): JsonSchema => {
    if (given === false) return { not: {} } as JsonSchema;
    if (!isObject(given) || depth > MAX_DEPTH || ++nodes > MAX_NODES) return {};
    if (typeof given.$ref === "string") {
      // a schema that holds itself is any value from there on
      if (refs.includes(given.$ref)) return {};
      const { $ref, ...beside } = given;
      const at = target($ref);
      return clean({ ...(isObject(at) ? at : {}), ...beside }, depth + 1, [...refs, $ref]);
    }
    const out: Record<string, unknown> = {};
    const sub = (value: unknown) => clean(value, depth + 1, refs);
    const type = Array.isArray(given.type) ? given.type : [given.type];
    const types = type.filter((t) => TYPES.includes(t as string));
    if (types.length) out.type = types.length === 1 ? types[0] : types;
    if (typeof given.description === "string") out.description = line(given.description, 500);
    const odd = isObject(given.properties)
      ? Object.keys(given.properties).filter((n) => !NAME.test(n) || n === "__proto__")
      : [];
    // names that providers refuse: any object, its names told in words
    if (odd.length)
      out.description = line(
        `${out.description ?? ""} Properties: ${Object.keys(given.properties as object).join(", ")}`,
        500,
      );
    else if (isObject(given.properties)) {
      const names = Object.keys(given.properties);
      out.properties = Object.fromEntries(
        names.map((n) => [n, sub((given.properties as Record<string, unknown>)[n])]),
      );
    }
    if (Array.isArray(given.required) && !odd.length) {
      const names = given.required.filter((n) => typeof n === "string" && n.length <= 200);
      out.required = [...new Set(names)];
    }
    if (odd.length) out.additionalProperties = true;
    else if (typeof given.additionalProperties === "boolean")
      out.additionalProperties = given.additionalProperties;
    else if (isObject(given.additionalProperties))
      out.additionalProperties = sub(given.additionalProperties);
    if (isObject(given.items)) out.items = sub(given.items);
    else if (types.includes("array")) out.items = {};
    for (const k of ["prefixItems", "anyOf", "oneOf", "allOf"])
      if (Array.isArray(given[k]) && given[k].length) out[k] = given[k].map(sub);
    for (const k of COUNTS)
      if (Number.isInteger(given[k]) && (given[k] as number) >= 0) out[k] = given[k];
    for (const k of NUMBERS) if (Number.isFinite(given[k])) out[k] = given[k];
    if (Array.isArray(given.enum) && given.enum.length && small(given.enum)) out.enum = given.enum;
    for (const k of ["const", "default"]) if (k in given && small(given[k])) out[k] = given[k];
    // an argument the protocol sends as a header too (MCP 2026-07-28)
    if (typeof given["x-mcp-header"] === "string") out["x-mcp-header"] = given["x-mcp-header"];
    return out as JsonSchema;
  };
  const cleaned = clean(schema, 0, []);
  // a tool's arguments are an object; past the limits, any object: the server checks them itself
  if (nodes > MAX_NODES || JSON.stringify(cleaned).length > MAX_SCHEMA) return { type: "object" };
  const root = Object.entries(cleaned).filter(([k]) => !NOT_AT_ROOT.includes(k));
  return { ...Object.fromEntries(root), type: "object" };
}

/** The tools a server listed, as they are kept, and how many were left out. */
export function toolsOf(
  listed: readonly Listed[],
  server: string,
): { tools: OutsideTool[]; left: number } {
  const taken = new Set<string>();
  const tools = listed.slice(0, MAX_TOOLS).flatMap((t): OutsideTool[] => {
    if (typeof t.name !== "string" || !t.name || t.name.length > 200) return [];
    const key = unique(slug(t.name) || "tool", taken);
    taken.add(key);
    return [
      {
        key,
        name: t.name,
        title: line(t.title ?? t.annotations?.title ?? t.name, 100) || t.name,
        description: line(
          `From the outside server ${server}: ${t.description ?? t.title ?? t.name}`,
          1200,
        ),
        // a tool without the mark is one that writes
        reads: t.annotations?.readOnlyHint === true,
        input: cleanSchema(t.inputSchema),
      },
    ];
  });
  return { tools, left: listed.length - tools.length };
}
