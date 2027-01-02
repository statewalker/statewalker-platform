// The runtime's MCP server against the MCP 2026-07-28 specification (ADR agent-and-ui-protocols,
// decision 9; statewalker/statewalker-root#921): every request and reply of these exchanges is
// validated against the specification's own schema (tests/mcp-2026-07-28.schema.json, from
// modelcontextprotocol/modelcontextprotocol schema/2026-07-28/schema.json). The core is
// stateless: no `initialize`, each request carries its version and the client's capabilities in
// `_meta` and its method and name in headers; `server/discover`, `tools/list` and `tools/call`;
// a tool's questions come back as `input_required` with `elicitation/create` input requests, and
// the retry's `inputResponses` and `requestState` go to the runtime.

import Ajv2020 from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import { mcp } from "../../src/edge/mcp.js";
import type { EntryReply } from "../../src/index.js";
import schema from "./mcp-2026-07-28.schema.json" with { type: "json" };

const V = "2026-07-28";
// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
ajv.addSchema(schema, "mcp");
/** Throws unless `value` is a valid `def` of the specification's schema. */
function conforms(def: string, value: unknown) {
  const validate = ajv.getSchema(`mcp#/$defs/${def}`);
  if (!validate) throw new Error(`No ${def} in the schema`);
  if (!validate(value)) throw new Error(`Not a ${def}: ${ajv.errorsText(validate.errors)}`);
}

const TOOLS = [
  {
    name: "org_example__greet",
    title: "Greet",
    description: "Greet",
    inputSchema: { type: "object", properties: { name: { type: "string" } } },
  },
];

/** A runtime that answers: its card, its tools, and `tool` as `onTool` says. */
function runtime(onTool: (args: unknown[]) => unknown = () => ({ value: { result: "hi" } })) {
  const calls: { method: string; args: unknown[] }[] = [];
  const enter = async (method: string, args: unknown[]): Promise<EntryReply> => {
    calls.push({ method, args });
    if (method === "card")
      return { value: { title: "Acme", app: { id: "com.acme.app", version: "2.1.0" } } };
    if (method === "instructions") return { value: "Files are at resource://<storage>/<path>." };
    if (method === "tools") return { value: TOOLS };
    if (method === "tool") return onTool(args) as never;
    return { status: 404 as const, error: "no" };
  };
  return { enter, calls: () => calls.filter((c) => c.method !== "card") };
}

let id = 0;
const ELICITS = { elicitation: { form: {} } };
/** A conforming request (validated against `def`), with the transport's headers. */
function request(
  def: string,
  method: string,
  params: Record<string, unknown> = {},
  o: {
    caps?: object;
    headers?: Record<string, string | null>;
    meta?: object | null;
    /** A request that does not conform, on purpose. */
    raw?: boolean;
  } = {},
) {
  const body = {
    jsonrpc: "2.0",
    id: ++id,
    method,
    params: {
      ...params,
      ...(o.meta === null
        ? {}
        : {
            _meta: o.meta ?? {
              "io.modelcontextprotocol/protocolVersion": V,
              "io.modelcontextprotocol/clientInfo": { name: "conformance", version: "1.0.0" },
              "io.modelcontextprotocol/clientCapabilities": o.caps ?? {},
            },
          }),
    },
  };
  if (o.meta === undefined && !o.raw) conforms(def, body);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": V,
    "mcp-method": method,
    ...(typeof params.name === "string" ? { "mcp-name": params.name } : {}),
  };
  for (const [k, v] of Object.entries(o.headers ?? {}))
    if (v === null) delete headers[k];
    else headers[k] = v;
  return new Request("http://local/mcp/a/b", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

const reply = async (res: Response) => ({ status: res.status, body: (await res.json()) as Json });
const SERVER = { name: "com.acme.app", title: "Acme", version: "2.1.0" };

test("server/discover: the versions, the capabilities, the instructions and the application's name", async () => {
  const { enter } = runtime();
  const { status, body } = await reply(
    await mcp(request("DiscoverRequest", "server/discover"), enter),
  );
  expect(status).toBe(200);
  conforms("DiscoverResultResponse", body);
  expect(body.result).toMatchObject({
    resultType: "complete",
    supportedVersions: [V],
    capabilities: { tools: {} },
    instructions: "Files are at resource://<storage>/<path>.",
    _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
  });
  expect(JSON.stringify(body)).not.toMatch(/statewalker/i);
});

test("server/discover answers without instructions when the runtime can't give them", async () => {
  const { body } = await reply(
    await mcp(request("DiscoverRequest", "server/discover"), async (method) => {
      if (method === "instructions") throw new Error("broken plugin");
      return { status: 404 as const, error: "no" };
    }),
  );
  conforms("DiscoverResultResponse", body);
  expect(body.result).not.toHaveProperty("instructions");
});

test("tools/list: the runtime's tools, cacheable for the caller only", async () => {
  const { enter } = runtime();
  const { status, body } = await reply(await mcp(request("ListToolsRequest", "tools/list"), enter));
  expect(status).toBe(200);
  conforms("ListToolsResultResponse", body);
  expect(body.result).toMatchObject({
    resultType: "complete",
    tools: TOOLS,
    cacheScope: "private",
    _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
  });
});

test("tools/call: a result, structured; a failure is a tool error", async () => {
  const ok = runtime(() => ({ value: { result: { greeting: "Hello Ada" } } }));
  const call = (enter: typeof ok.enter) =>
    mcp(
      request("CallToolRequest", "tools/call", {
        name: "org_example__greet",
        arguments: { name: "Ada" },
      }),
      enter,
    );
  const done = await reply(await call(ok.enter));
  conforms("CallToolResultResponse", done.body);
  conforms("CallToolResult", done.body.result);
  expect(done.body.result).toMatchObject({
    resultType: "complete",
    content: [{ type: "text", text: JSON.stringify({ greeting: "Hello Ada" }) }],
    structuredContent: { greeting: "Hello Ada" },
  });
  // a client without elicitation answers nothing in band: the runtime gets no input
  // and it is told what the client calls itself
  expect(ok.calls()).toEqual([
    { method: "tool", args: ["org_example__greet", { name: "Ada" }, null, "conformance"] },
  ]);
  const failed = await reply(
    await call(runtime(() => ({ status: 403, error: "Not yours" })).enter),
  );
  conforms("CallToolResult", failed.body.result);
  expect(failed.body.result).toMatchObject({
    resultType: "complete",
    isError: true,
    structuredContent: { code: "forbidden" },
  });
  const thrown = await reply(
    await call(
      runtime(() => {
        throw new Error("You denied it");
      }).enter,
    ),
  );
  expect(thrown.body.result).toMatchObject({
    isError: true,
    content: [{ type: "text", text: "You denied it" }],
    structuredContent: { code: "internal" },
  });
  const unknown = await reply(await call(runtime(() => ({ status: 404, error: "No tool" })).enter));
  expect(unknown.body.error.code).toBe(-32602);
});

// A command's contract on the wire (ADR fragment-declaration-api, point 10;
// statewalker/statewalker-root#1006): a tool with its `outputSchema` and its declared codes, a
// result as `structuredContent` (a non-object one wrapped as `{ result }`, as its `outputSchema`
// says), and a declared error as `isError` with `structuredContent: { code, data }`.
test("tools: an outputSchema, a structured result and a declared error, all valid", async () => {
  const FIND = {
    name: "org_example__find",
    title: "Find a note",
    description: 'Find a note Errors: not-found (No note "{id}").',
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    outputSchema: {
      type: "object",
      properties: { id: { type: "string" }, text: { type: "string" } },
      required: ["id", "text"],
    },
  };
  const COUNT = {
    name: "org_example__count",
    title: "Count",
    description: "Count",
    inputSchema: { type: "object" },
    outputSchema: {
      type: "object",
      properties: { result: { type: "integer" } },
      required: ["result"],
    },
  };
  const replies: Record<string, EntryReply> = {
    found: { value: { result: { id: "n1", text: "First" } } },
    counted: { value: { result: 3, wrapped: true } },
    missing: {
      status: 422,
      error: 'No note "n9"',
      failure: { code: "not-found", message: 'No note "n9"', data: { id: "n9" } },
    },
    refused: {
      status: 400,
      error: "Invalid arguments: id: The note's id",
      failure: {
        code: "invalid-input",
        message: "Invalid arguments: id: The note's id",
        data: { problems: [{ at: "/id", message: "Expected a string." }] },
      },
    },
    broken: {
      status: 500,
      error: "Internal error",
      failure: { code: "internal", message: "Internal error" },
    },
  };
  let next = "found";
  const { enter } = runtime(() => replies[next]);
  const tools = async () => {
    const list = runtime().enter;
    return (await mcp(request("ListToolsRequest", "tools/list"), async (m, a) =>
      m === "tools" ? { value: [FIND, COUNT] } : list(m, a),
    )) as Response;
  };
  const listed = await reply(await tools());
  conforms("ListToolsResultResponse", listed.body);
  for (const t of listed.body.result.tools) conforms("Tool", t);
  expect(listed.body.result.tools[0].outputSchema).toEqual(FIND.outputSchema);

  const call = async (what: string, name = FIND.name) => {
    next = what;
    const r = await reply(
      await mcp(request("CallToolRequest", "tools/call", { name, arguments: { id: "n1" } }), enter),
    );
    conforms("CallToolResultResponse", r.body);
    conforms("CallToolResult", r.body.result);
    return r.body.result;
  };
  expect(await call("found")).toMatchObject({ structuredContent: { id: "n1", text: "First" } });
  expect(await call("counted", COUNT.name)).toMatchObject({ structuredContent: { result: 3 } });
  expect(await call("missing")).toEqual({
    resultType: "complete",
    isError: true,
    content: [{ type: "text", text: 'No note "n9"' }],
    structuredContent: { code: "not-found", data: { id: "n9" } },
    _meta: { "io.modelcontextprotocol/serverInfo": SERVER },
  });
  expect(await call("refused")).toMatchObject({
    isError: true,
    structuredContent: {
      code: "invalid-input",
      data: { problems: [{ at: "/id", message: "Expected a string." }] },
    },
  });
  expect(await call("broken")).toMatchObject({
    isError: true,
    content: [{ type: "text", text: "Internal error" }],
    structuredContent: { code: "internal" },
  });
});

test("tools/call: a question is an input request; the retry carries the answers and the state", async () => {
  const QUESTION = { title: "Your name", message: "What is your name?", fields: ["name", "city"] };
  const APPROVAL = { title: "Allow org.example/add?", message: "An agent asks to add." };
  const rt = runtime((args) =>
    args[2] && (args[2] as Json).state
      ? { value: { result: { answers: (args[2] as Json).answers } } }
      : { value: { asks: { "q1-a": QUESTION, "q2-b": APPROVAL }, state: "sealed" } },
  );
  const first = await reply(
    await mcp(
      request(
        "CallToolRequest",
        "tools/call",
        { name: "org_example__greet", arguments: {} },
        {
          caps: ELICITS,
        },
      ),
      rt.enter,
    ),
  );
  expect(first.status).toBe(200);
  conforms("CallToolResultResponse", first.body);
  conforms("InputRequiredResult", first.body.result);
  const { result } = first.body;
  expect(result.resultType).toBe("input_required");
  expect(result.requestState).toBe("sealed");
  for (const r of Object.values(result.inputRequests)) conforms("ElicitRequest", r);
  expect(result.inputRequests["q1-a"]).toEqual({
    method: "elicitation/create",
    params: {
      mode: "form",
      message: "Your name: What is your name?",
      requestedSchema: {
        type: "object",
        properties: {
          name: { type: "string", title: "name" },
          city: { type: "string", title: "city" },
        },
        required: ["name", "city"],
      },
    },
  });
  expect(result.inputRequests["q2-b"].params).toMatchObject({
    message: "Allow org.example/add?: An agent asks to add.",
    requestedSchema: { type: "object", properties: {} },
  });
  expect(result._meta).toEqual({ "io.modelcontextprotocol/serverInfo": SERVER });

  const inputResponses = {
    "q1-a": { action: "accept", content: { name: "Ada", city: "London" } },
    "q2-b": { action: "decline" },
  };
  const retry = await reply(
    await mcp(
      request(
        "CallToolRequest",
        "tools/call",
        { name: "org_example__greet", arguments: {}, inputResponses, requestState: "sealed" },
        { caps: ELICITS },
      ),
      rt.enter,
    ),
  );
  conforms("CallToolResultResponse", retry.body);
  expect(retry.body.result.resultType).toBe("complete");
  expect(rt.calls().at(-1)).toEqual({
    method: "tool",
    args: [
      "org_example__greet",
      {},
      {
        answers: {
          "q1-a": { accepted: true, values: { name: "Ada", city: "London" } },
          "q2-b": { accepted: false },
        },
        state: "sealed",
      },
      "conformance",
    ],
  });
  // answers that are not ElicitResults are invalid parameters
  const malformed = await reply(
    await mcp(
      request(
        "CallToolRequest",
        "tools/call",
        { name: "org_example__greet", inputResponses: { "q1-a": { action: "maybe" } } },
        { caps: ELICITS, raw: true },
      ),
      rt.enter,
    ),
  );
  expect(malformed.status).toBe(400);
  conforms("JSONRPCErrorResponse", malformed.body);
  conforms("InvalidParamsError", malformed.body.error);
});

test("errors: unsupported version, missing _meta, header mismatch, unknown method, the legacy handshake", async () => {
  const { enter, calls } = runtime();
  const unsupported = await reply(
    await mcp(
      request(
        "ListToolsRequest",
        "tools/list",
        {},
        {
          meta: {
            "io.modelcontextprotocol/protocolVersion": "1900-01-01",
            "io.modelcontextprotocol/clientCapabilities": {},
          },
          headers: { "mcp-protocol-version": "1900-01-01" },
        },
      ),
      enter,
    ),
  );
  expect(unsupported.status).toBe(400);
  conforms("UnsupportedProtocolVersionError", unsupported.body);
  expect(unsupported.body.error.data).toEqual({ supported: [V], requested: "1900-01-01" });

  const noMeta = await reply(
    await mcp(request("ListToolsRequest", "tools/list", {}, { meta: null }), enter),
  );
  expect(noMeta.status).toBe(400);
  conforms("JSONRPCErrorResponse", noMeta.body);
  conforms("InvalidParamsError", noMeta.body.error);

  for (const headers of <Record<string, string | null>[]>[
    { "mcp-method": "tools/call" },
    { "mcp-method": null },
    { "mcp-protocol-version": null },
    { "mcp-protocol-version": "2025-11-25" },
  ]) {
    const mismatch = await reply(
      await mcp(request("ListToolsRequest", "tools/list", {}, { headers }), enter),
    );
    expect(mismatch.status).toBe(400);
    conforms("HeaderMismatchError", mismatch.body);
  }
  const named = (name: string | null) =>
    mcp(
      request(
        "CallToolRequest",
        "tools/call",
        { name: "org_example__greet" },
        {
          headers: { "mcp-name": name },
        },
      ),
      enter,
    );
  expect((await reply(await named("other"))).body.error.code).toBe(-32020);
  expect((await reply(await named(null))).body.error.code).toBe(-32020);
  // a name in the Base64 sentinel form is decoded before it is compared
  const encoded = `=?base64?${Buffer.from("org_example__greet").toString("base64")}?=`;
  expect((await reply(await named(encoded))).body.result.resultType).toBe("complete");

  const unknown = await reply(await mcp(request("JSONRPCRequest", "ping"), enter));
  expect(unknown.status).toBe(404);
  conforms("JSONRPCErrorResponse", unknown.body);
  conforms("MethodNotFoundError", unknown.body.error);

  // a 2025 client's handshake: told the versions this server speaks
  const legacy = await mcp(
    new Request("http://local/mcp/a/b", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "x", version: "1" },
        },
      }),
    }),
    enter,
  );
  const legacyBody = (await legacy.json()) as Json;
  expect(legacy.status).toBe(400);
  conforms("UnsupportedProtocolVersionError", legacyBody);
  expect(legacyBody.error.data).toEqual({ supported: [V], requested: "2025-06-18" });
  // the refused requests reached nothing: only the call whose name was encoded ran
  expect(calls()).toEqual([
    { method: "tool", args: ["org_example__greet", {}, null, "conformance"] },
  ]);
});

test("the transport: POST only, a notification is accepted, a body that is not JSON is a parse error", async () => {
  const { enter } = runtime();
  expect((await mcp(new Request("http://local/mcp/a/b"), enter)).status).toBe(405);
  expect((await mcp(new Request("http://local/mcp/a/b", { method: "DELETE" }), enter)).status).toBe(
    405,
  );
  const note = await mcp(
    new Request("http://local/mcp/a/b", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: {} }),
    }),
    enter,
  );
  expect(note.status).toBe(202);
  const bad = await reply(
    await mcp(new Request("http://local/mcp/a/b", { method: "POST", body: "{" }), enter),
  );
  expect(bad.status).toBe(400);
  conforms("JSONRPCErrorResponse", bad.body);
  conforms("ParseError", bad.body.error);
});
