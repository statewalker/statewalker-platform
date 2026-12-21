// The kernel's JSON Schema checker (@cfworker/json-schema): what the kernel's own schemas (`s.*`,
// schema.ts) check values with, from their `~standard.validate`, and nothing else (ADR
// fragment-declaration-api, amendment of 2026-12-21 "Standard Schema is the validation API";
// statewalker/statewalker-root#1031). Not exported by the package: code checks a value with
// `validate` (schema.ts), which asks the schema itself, so a bundle carries this checker only when
// it makes a kernel schema.

import { Validator } from "@cfworker/json-schema";
import type { Problem } from "./json-schema.js";

/** The keywords that only report that something below them failed. */
const ENCLOSING = new Set([
  "properties",
  "items",
  "prefixItems",
  "additionalProperties",
  "allOf",
  "anyOf",
  "oneOf",
  "$ref",
]);

const validators = new WeakMap<object, Validator>();

/** `value` as JSON reads it: an `undefined` property is absent, an `undefined` item is null. The
 * validator refuses `undefined` outright, and an in-process caller or handler may leave optional
 * keys undefined. Copies only what holds an `undefined`. */
function asJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined;
    value.forEach((item, i) => {
      const json = item === undefined ? null : asJson(item);
      if (json === item) return;
      copy ??= value.slice();
      copy[i] = json;
    });
    return copy ?? value;
  }
  if (
    value === null ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return value;
  let copy: Record<string, unknown> | undefined;
  for (const [key, item] of Object.entries(value)) {
    const json = item === undefined ? undefined : asJson(item);
    if (json !== item || item === undefined) {
      copy ??= { ...(value as Record<string, unknown>) };
      if (json === undefined) delete copy[key];
      else copy[key] = json;
    }
  }
  return copy ?? value;
}

/** What is wrong with `value` against plain JSON Schema `schema` (2020-12): none when it fits. One
 * checker per schema object, kept while the schema lives. */
export function checkJson(schema: object, value: unknown): Problem[] {
  let validator = validators.get(schema);
  if (!validator) {
    validator = new Validator(schema as never, "2020-12", false);
    validators.set(schema, validator);
  }
  const { valid, errors } = validator.validate(asJson(value));
  if (valid) return [];
  // the validator reports every enclosing keyword too: keep the leaves
  const leaves = errors.filter((e) => !ENCLOSING.has(e.keyword));
  const seen = new Set<string>();
  return (leaves.length ? leaves : errors).flatMap((e) => {
    const at = decodeURIComponent(e.instanceLocation.replace(/^#/, "")) || "/";
    // a `false` schema is what `additionalProperties: false` puts under a property not declared
    const message = e.keyword === "false" ? "Not expected." : e.error;
    const key = `${at}\n${message}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ at, message }];
  });
}
