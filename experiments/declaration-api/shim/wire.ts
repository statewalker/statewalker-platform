// PROTOTYPE (statewalker/statewalker-root#961): what the runtime would show of a command token
// under the ADR fragment-declaration-api, point 10, from the token alone. Today's runtime
// (core.app-runtime `openapi()`, `tools()`) reads only `input`; these functions are what its two
// generators would add, so the prototype can check the shapes without changing core packages.

import type { Command, CommandError, JsonSchema } from "./contract.ts";

/** The error envelope every command answers with when it fails. */
const errorEnvelope = (data: JsonSchema | undefined, code: string): JsonSchema => ({
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { const: code },
        message: { type: "string" },
        ...(data ? { data } : {}),
      },
      required: ["code", "message"],
    },
  },
  required: ["error"],
});

/** The codes the runtime adds to every command: its input refused, or an undeclared throw. */
export const RUNTIME_ERRORS: Record<string, JsonSchema> = {
  "invalid-input": {
    type: "object",
    description: "The arguments do not fit the command's input schema",
    properties: {
      problems: {
        type: "array",
        items: {
          type: "object",
          properties: { at: { type: "string" }, message: { type: "string" } },
        },
      },
    },
  },
  internal: { type: "object", description: "Something went wrong; the details are in the log" },
};

/** The OpenAPI 3.1 operation of `POST /commands/<id>`: request body = input, 200 = output, 400
 * and 422 = `oneOf` the error envelopes (422 for the declared ones, 400 for `invalid-input`), 500
 * = `internal`. */
export function openapiOperation(
  token: Command<unknown, unknown, Record<string, unknown>>,
  title?: string,
) {
  const declared = Object.entries(token.errors ?? {});
  const json = (schema: JsonSchema) => ({ content: { "application/json": { schema } } });
  return {
    operationId: token.id,
    ...(title ? { summary: title } : {}),
    requestBody: { required: true, ...json((token.input as JsonSchema) ?? { type: "object" }) },
    responses: {
      "200": { description: "The result", ...json(token.output ?? {}) },
      "400": {
        description: "The arguments do not fit the input schema",
        ...json(errorEnvelope(RUNTIME_ERRORS["invalid-input"], "invalid-input")),
      },
      ...(declared.length
        ? {
            "422": {
              description: "A declared error",
              ...json({ oneOf: declared.map(([code, data]) => errorEnvelope(data, code)) }),
            },
          }
        : {}),
      "500": { description: "An internal error", ...json(errorEnvelope(undefined, "internal")) },
    },
  };
}

/** The MCP tool (2025-06-18 and later): `inputSchema`, and `outputSchema` when the token has one
 * (MCP requires an object there: a non-object output is wrapped as `{ result }`). The declared
 * errors go into the description, since MCP has no field for them. */
export function mcpTool(
  token: Command<unknown, unknown, Record<string, unknown>>,
  name: string,
  title?: string,
) {
  const codes = Object.entries(token.errors ?? {}).map(
    ([code, s]) => `${code}${s.description ? ` (${String(s.description)})` : ""}`,
  );
  const output = token.output;
  return {
    name,
    ...(title ? { title } : {}),
    description: [title ?? token.id, codes.length ? `Errors: ${codes.join(", ")}.` : ""]
      .filter(Boolean)
      .join(" "),
    inputSchema: token.input ?? { type: "object" },
    ...(output
      ? {
          outputSchema:
            output.type === "object"
              ? output
              : { type: "object", properties: { result: output }, required: ["result"] },
        }
      : {}),
  };
}

/** A tool call's result (MCP `CallToolResult`): `structuredContent` the command's result, or, for
 * a failure, `isError` with `structuredContent` `{ code, data }` and the message as text. */
export function mcpResult(outcome: { result: unknown } | { error: CommandError }) {
  if ("error" in outcome) {
    const { code, message, data } = outcome.error;
    return {
      isError: true,
      content: [{ type: "text", text: message }],
      structuredContent: { code, ...(data !== undefined ? { data } : {}) },
    };
  }
  return {
    content: [{ type: "text", text: JSON.stringify(outcome.result) }],
    structuredContent: outcome.result,
  };
}
