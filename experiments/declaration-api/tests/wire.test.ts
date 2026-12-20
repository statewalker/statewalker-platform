// A declared error on the wire (ADR fragment-declaration-api, point 10; statewalker/statewalker-root#961).
//
// 1. Today's runtime, unchanged: what OpenAPI and MCP show of `RemoveNote` and its declared error
//    `not-found`. MCP lists the input with its limits (the shim's JSON Schema reaches it), but no
//    `outputSchema` and nothing of the error; a failed call is `isError` with the message only;
//    the JSON API answers `{ error: <message> }`, without the code or the data.
// 2. What the ADR asks, from the token alone (shim/wire.ts): the OpenAPI operation (`422` `oneOf`
//    the declared errors), the MCP tool (`outputSchema`) and the MCP result of the same failure
//    (`isError`, `structuredContent` `{ code, data }`), each checked: the MCP ones against the
//    specification's schema, the failure against the OpenAPI operation's own `422` schema.

import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import schema from "../../../packages/core.edge/tests/mcp-2026-07-28.schema.json" with {
  type: "json",
};
import { GreetingJob } from "../fragments/org.statewalker.hello/src/api.ts";
import hello from "../fragments/org.statewalker.hello/src/index.ts";
import { RemoveNote } from "../fragments/org.statewalker.notes/src/api.ts";
import notes from "../fragments/org.statewalker.notes/src/index.ts";
import { CommandFailure, validate } from "../shim/index.ts";
import { mcpResult, mcpTool, openapiOperation } from "../shim/wire.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;
const V = "2026-07-28";
const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
ajv.addSchema(schema, "mcp");
function conforms(def: string, value: unknown) {
  const check = ajv.getSchema(`mcp#/$defs/${def}`);
  if (!check) throw new Error(`No ${def} in the schema`);
  if (!check(value)) throw new Error(`Not a ${def}: ${ajv.errorsText(check.errors)}`);
}

let id = 0;
const mcpCall = (method: string, params: Record<string, unknown>) => ({
  jsonrpc: "2.0",
  id: ++id,
  method,
  params: {
    ...params,
    _meta: {
      "io.modelcontextprotocol/protocolVersion": V,
      "io.modelcontextprotocol/clientInfo": { name: "prototype", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  },
});

test("today's runtime: MCP and the JSON API carry the message of a declared error, not its code", async () => {
  const app = await testApplication([l10n, workbench, notes], { owner: "alice" });
  const token = await app.host.login("alice");
  const post = async (body: object, method: string, name?: string) => {
    const res = await app.host.fetch(
      new Request(`http://local/mcp/${app.runtime}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": V,
          "mcp-method": method,
          ...(name ? { "mcp-name": name } : {}),
        },
        body: JSON.stringify(body),
      }),
    );
    return (await res.json()) as Json;
  };
  const list = await post(mcpCall("tools/list", {}), "tools/list");
  conforms("ListToolsResultResponse", list);
  const tool = list.result.tools.find((t: Json) => t.name === "org_statewalker_notes__remove");
  // the input, as the shim converted it from Valibot: the description reaches agents
  expect(tool.inputSchema).toEqual(RemoveNote.input);
  expect(tool.inputSchema.properties.id.description).toBe("The note's id (from list)");
  // today: no outputSchema, and the declared errors nowhere
  expect(tool.outputSchema).toBeUndefined();
  expect(JSON.stringify(tool)).not.toContain("not-found");

  const call = await post(
    mcpCall("tools/call", { name: tool.name, arguments: { id: "n9" } }),
    "tools/call",
    tool.name,
  );
  conforms("CallToolResultResponse", call);
  expect(call.result).toMatchObject({
    isError: true,
    content: [{ type: "text", text: 'No note "n9"' }],
  });
  expect(call.result.structuredContent).toBeUndefined();

  // the JSON API: the message only
  await expect(app.run(RemoveNote, { id: "n9" })).rejects.toThrow('No note "n9"');
  // a refused input never reaches the command: the input schema's limits hold for every caller
  const blank = await post(
    mcpCall("tools/call", { name: "org_statewalker_notes__add", arguments: { text: " " } }),
    "tools/call",
    "org_statewalker_notes__add",
  );
  expect(blank.result.content[0].text).toBe("Invalid arguments: text: The note's text (not empty)");
});

/** Runs a command of `fragment` in process, its server part answering `server`: the error the
 * shim makes, before today's runtime turns it into a message. */
async function failureOf(
  fragment: typeof notes | typeof hello,
  command: { id: string },
  args: object,
  server: Record<string, (...a: unknown[]) => unknown>,
): Promise<CommandFailure> {
  const remote = new Proxy(server, { get: (s, m) => s[String(m)] ?? (() => undefined) });
  const link = {
    id: fragment.id,
    server: remote,
    for: () => ({ server: remote }),
    instance: () => ({ server: remote, for: () => ({ server: remote }) }),
    setting: async () => undefined,
    on: () => () => {},
    answer: () => () => {},
  };
  const c = (fragment.contributes?.(link as never) ?? []).find(
    (x) => x.kind === "command" && x.id === command.id,
  );
  if (c?.kind !== "command") throw new Error(`No command ${command.id}`);
  const workspace = { registry: { has: () => false }, require: () => undefined };
  const runtime = {};
  try {
    await c.run({ workspace, runtime } as never, args);
  } catch (e) {
    if (e instanceof CommandFailure) return e;
    throw e;
  }
  throw new Error("It did not fail");
}

test("the ADR's wire: OpenAPI 422 oneOf the declared errors, MCP outputSchema and structuredContent", async () => {
  for (const [fragment, token, args, server, data] of [
    [notes, RemoveNote, { id: "n9" }, { remove: () => undefined }, { id: "n9" }],
    [hello, GreetingJob, { job: "nobody" }, { greetingJob: () => undefined }, { job: "nobody" }],
  ] as const) {
    const failure = await failureOf(fragment, token, args, server);
    expect(failure.wire).toEqual({
      code: "not-found",
      message: expect.stringContaining(Object.values(data)[0] as string),
      data,
    });

    // OpenAPI: the failure fits the operation's own 422 response
    const op = openapiOperation(token as never);
    const unprocessable = op.responses["422"]?.content["application/json"].schema;
    expect(unprocessable).toBeDefined();
    expect(validate(unprocessable as object, { error: failure.wire })).toEqual([]);
    expect(
      validate(unprocessable as object, { error: { ...failure.wire, code: "other" } }),
    ).not.toEqual([]);
    expect(op.responses["200"].content["application/json"].schema).toEqual(token.output);

    // MCP: the tool and the failed call, against the specification's schema
    const tool = mcpTool(token as never, token.id.replace(/[./]/g, "_"), "A title");
    conforms("Tool", tool);
    expect(tool.outputSchema).toBeDefined();
    expect(tool.description).toContain("not-found");
    const result = { resultType: "complete", ...mcpResult({ error: failure.wire }) };
    conforms("CallToolResult", result);
    expect(result).toMatchObject({ isError: true, structuredContent: { code: "not-found", data } });
  }
});

test("an undeclared throw is `internal`: the caller learns nothing of it", async () => {
  const failure = await failureOf(
    notes,
    RemoveNote,
    { id: "n1" },
    {
      remove: () => {
        throw new Error("the disk is on fire at /var/secret");
      },
    },
  );
  expect(failure.wire).toEqual({ code: "internal", message: "Something went wrong" });
});

test("a result that does not fit `output` is `internal` too", async () => {
  const failure = await failureOf(
    hello,
    GreetingJob,
    { job: "j1" },
    {
      greetingJob: () => ({ status: 42 }),
    },
  );
  expect(failure.code).toBe("internal");
});
