// PROTOTYPE: the JSON Schema a command's token declares for its arguments (an MCP tool's
// `inputSchema`, spec §13), and the check a call passes before `run`. Only what the tokens use:
// type, properties, required, additionalProperties: false, enum, items.

export interface JsonSchema {
  type?: "object" | "string" | "number" | "integer" | "boolean" | "array";
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: unknown[];
  items?: JsonSchema;
}

const typeOf = (value: unknown): string =>
  Array.isArray(value)
    ? "array"
    : value === null
      ? "null"
      : Number.isInteger(value)
        ? "integer"
        : typeof value;

/** What is wrong with `value` against `schema`, one line each; empty when it fits. */
export function validate(schema: JsonSchema, value: unknown, at = "arguments"): string[] {
  const type = typeOf(value);
  if (schema.type) {
    const fits = schema.type === type || (schema.type === "number" && type === "integer");
    if (!fits) return [`${at}: a ${schema.type}, not ${type}`];
  }
  if (schema.enum && !schema.enum.includes(value))
    return [`${at}: one of ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}`];
  const errors: string[] = [];
  if (type === "object") {
    const object = value as Record<string, unknown>;
    for (const key of schema.required ?? [])
      if (object[key] === undefined) errors.push(`${at}.${key}: required`);
    for (const [key, v] of Object.entries(object)) {
      const property = schema.properties?.[key];
      if (property) errors.push(...validate(property, v, `${at}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${at}.${key}: not expected`);
    }
  }
  if (type === "array" && schema.items)
    (value as unknown[]).forEach((v, i) => {
      errors.push(...validate(schema.items as JsonSchema, v, `${at}[${i}]`));
    });
  return errors;
}
