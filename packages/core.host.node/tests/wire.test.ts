// Typed results and error envelopes on every wire (ADR fragment-declaration-api, point 10;
// statewalker/statewalker-root#1006), through the in-process host's edge, as every caller reaches
// a runtime:
// - the OpenAPI document shows each http-exposed command's contract: its input as the request
//   body, its output as the `200`, `400` for `invalid-input`, `422` `oneOf` its declared errors'
//   envelopes, `500` for `internal`, `403` for access; and each failure the runtime answers fits
//   its own operation's schema for its status (the prototype's `tests/wire.test.ts`,
//   statewalker/statewalker-platform#505);
// - the JSON API answers every failure `{ error: { code, message, data? } }`;
// - the MCP server lists each tool's title, `outputSchema` and declared codes, answers a result
//   as `structuredContent` and a failure as `isError` with `structuredContent: { code, data }`,
//   each valid against the MCP 2026-07-28 schema;
// - `testApplication` throws a `CommandFailure` with the code and the data.

import {
  type Application,
  CommandFailure,
  command,
  commandToken,
  defineFragment,
  fail,
  newCatalog,
  validate,
} from "@statewalker/core.kernel";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import schema from "../../core.app-runtime/tests/edge/mcp-2026-07-28.schema.json" with {
  type: "json",
};
import { localHost } from "../src/index.js";
import { testApplication } from "../src/testing.js";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

const ID = "org.example.wire";
const NOTES: Record<string, string> = { n1: "First" };

/** A note by its id; `not-found` its declared error. */
const Find = commandToken(`${ID}/find`, {
  title: "Find a note",
  access: "read",
  expose: ["mcp", "http"],
  http: { method: "GET", path: "notes/:id" },
  input: {
    type: "object",
    properties: { id: { type: "string", minLength: 1, description: "The note's id" } },
    required: ["id"],
    additionalProperties: false,
  },
  output: {
    type: "object",
    properties: { id: { type: "string" }, text: { type: "string" } },
    required: ["id", "text"],
  },
  errors: {
    "not-found": {
      type: "object",
      description: 'No note "{id}"',
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
});

/** How many notes: an output that is no object. */
const Count = commandToken(`${ID}/count`, {
  title: "Count the notes",
  access: "read",
  expose: ["mcp", "http"],
  input: { type: "object" },
  output: { type: "integer" },
});

/** Fails with what it did not declare. */
const Broken = commandToken(`${ID}/broken`, {
  title: "Broken",
  access: "read",
  expose: ["mcp", "http"],
  input: { type: "object" },
  output: { type: "object" },
});

const wire = defineFragment({
  id: ID,
  version: "1.0.0",
  contributes: () => [
    command(Find, async (_ctx, { id }) => {
      const text = NOTES[String(id)];
      if (text === undefined) return fail(Find, "not-found", { id: String(id) });
      return { id: String(id), text };
    }),
    command(Count, async () => Object.keys(NOTES).length),
    command(Broken, async () => {
      throw new Error("the disk is on fire");
    }),
  ],
});

const RT = "alice/wire";
const PREFIX = "/runtimes/alice/wire";

async function setUp() {
  const app: Application = { id: "org.example.app.wire", version: "1.0.0", fragments: [ID] };
  const host = localHost(newCatalog([app], [wire]));
  const alice = await host.login("alice");
  await host.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  const send = async (path: string, init: RequestInit = {}, token = alice) => {
    const res = await host.fetch(
      new Request(`http://local${PREFIX}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      }),
    );
    return { status: res.status, body: (await res.json()) as Json };
  };
  const post = (path: string, body: unknown, token?: string) =>
    send(path, { method: "POST", body: JSON.stringify(body) }, token);
  return { host, alice, send, post };
}

/** The schema of `operation`'s response `status`. */
const responseSchema = (operation: Json, status: string) =>
  operation.responses?.[status]?.content?.["application/json"]?.schema;

/** Whether `value` fits `schema` (the kernel's validator, JSON Schema 2020-12 as OpenAPI 3.1's). */
const fits = (schema: Json, value: unknown) => validate(schema, value).length === 0;

test("OpenAPI: each http-exposed command's input, output and errors, by status", async () => {
  const { send } = await setUp();
  const { status, body: doc } = await send("/.well-known/openapi.json");
  expect(status).toBe(200);
  const find = doc.paths[`/commands/${Find.id}`].post;
  expect(find.summary).toBe("Find a note");
  expect(find.requestBody.content["application/json"].schema).toEqual(Find.input);
  // `<prefix>/commands/<id>` answers `{ value }`
  expect(responseSchema(find, "200")).toEqual({
    type: "object",
    properties: { value: Find.output },
    required: ["value"],
  });
  for (const s of ["400", "403", "422", "500"]) expect(responseSchema(find, s)).toBeDefined();
  // the 422 is one of the declared errors' envelopes, and no other code
  const unprocessable = responseSchema(find, "422");
  expect(
    fits(unprocessable, { error: { code: "not-found", message: "m", data: { id: "x" } } }),
  ).toBe(true);
  expect(fits(unprocessable, { error: { code: "other", message: "m" } })).toBe(false);
  expect(fits(unprocessable, { error: { code: "not-found", message: "m", data: {} } })).toBe(false);
  // a command with no declared errors has no 422
  expect(responseSchema(doc.paths[`/commands/${Count.id}`].post, "422")).toBeUndefined();
  // a declared route answers its value itself
  const route = doc.paths[`/http/${ID}/notes/{id}`].get;
  expect(responseSchema(route, "200")).toEqual(Find.output);
  expect(responseSchema(route, "422")).toEqual(unprocessable);
});

test("each failure the runtime answers fits its own operation's schema for its status", async () => {
  const { send, post } = await setUp();
  const { body: doc } = await send("/.well-known/openapi.json");
  const at = (path: string, method = "post") => doc.paths[path][method];
  const cases: [string, Json, { status: number; body: Json }, number, string][] = [
    [
      "a refused input",
      at(`/commands/${Find.id}`),
      await post(`/commands/${Find.id}`, { id: "" }),
      400,
      "invalid-input",
    ],
    [
      "a declared error",
      at(`/commands/${Find.id}`),
      await post(`/commands/${Find.id}`, { id: "n9" }),
      422,
      "not-found",
    ],
    [
      "a body that is not JSON",
      at(`/commands/${Find.id}`),
      await send(`/commands/${Find.id}`, { method: "POST", body: "not json" }),
      400,
      "bad-request",
    ],
    [
      "an undeclared throw",
      at(`/commands/${Broken.id}`),
      await post(`/commands/${Broken.id}`, {}),
      500,
      "internal",
    ],
    [
      "a declared error on a declared route",
      at(`/http/${ID}/notes/{id}`, "get"),
      await send(`/http/${ID}/notes/n9`),
      422,
      "not-found",
    ],
  ];
  for (const [what, operation, reply, status, code] of cases) {
    expect([what, reply.status, reply.body.error?.code]).toEqual([what, status, code]);
    const schema = responseSchema(operation, String(status));
    expect([what, validate(schema, reply.body)]).toEqual([what, []]);
  }
  const refused = cases[0]?.[2].body.error;
  expect(refused.data.problems).toEqual([{ at: expect.any(String), message: expect.any(String) }]);
  expect(cases[1]?.[2].body.error).toEqual({
    code: "not-found",
    message: 'No note "n9"',
    data: { id: "n9" },
  });
  // and a result fits its 200
  const ok = await post(`/commands/${Find.id}`, { id: "n1" });
  expect(ok).toEqual({ status: 200, body: { value: { id: "n1", text: "First" } } });
  expect(validate(responseSchema(at(`/commands/${Find.id}`), "200"), ok.body)).toEqual([]);
});

test("the JSON API answers every failure as { error: { code, message, data? } }", async () => {
  const { post, host } = await setUp();
  const declared = await post("/api/run", { args: [Find.id, { id: "n9" }] });
  expect(declared).toEqual({
    status: 422,
    body: { error: { code: "not-found", message: 'No note "n9"', data: { id: "n9" } } },
  });
  const refused = await post("/api/run", { args: [Find.id, { id: 1 }] });
  expect([refused.status, refused.body.error.code]).toEqual([400, "invalid-input"]);
  const broken = await post("/api/run", { args: [Broken.id, {}] });
  expect([broken.status, broken.body.error.code]).toEqual([500, "internal"]);
  // a stranger: refused for access, in the same envelope
  const stranger = await post(
    "/api/run",
    { args: [Find.id, { id: "n1" }] },
    await host.login("eve"),
  );
  expect(stranger.status).toBe(403);
  expect(stranger.body.error).toEqual({ code: "forbidden", message: expect.any(String) });
  // no token at all
  const anonymous = await host.fetch(
    new Request(`http://local${PREFIX}/api/describe`, { method: "POST", body: "{}" }),
  );
  expect(anonymous.status).toBe(401);
  expect(((await anonymous.json()) as Json).error).toEqual({
    code: "unauthenticated",
    message: expect.any(String),
  });
});

const V = "2026-07-28";
const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
ajv.addSchema(schema, "mcp");
function conforms(def: string, value: unknown) {
  const check = ajv.getSchema(`mcp#/$defs/${def}`);
  if (!check) throw new Error(`No ${def} in the schema`);
  if (!check(value)) throw new Error(`Not a ${def}: ${ajv.errorsText(check.errors)}`);
}

let id = 0;
async function mcp(
  post: (path: string, init: RequestInit) => Promise<{ status: number; body: Json }>,
  method: string,
  params: Record<string, unknown> = {},
) {
  const name = typeof params.name === "string" ? params.name : undefined;
  return post("/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": V,
      "mcp-method": method,
      ...(name ? { "mcp-name": name } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++id,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": V,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

test("MCP: tools with their title, outputSchema and codes; results as structuredContent; failures with their code", async () => {
  const { send } = await setUp();
  const list = await mcp(send, "tools/list");
  conforms("ListToolsResultResponse", list.body);
  const tools = Object.fromEntries(list.body.result.tools.map((t: Json) => [t.name, t]));
  const find = tools.org_example_wire__find;
  expect(find).toMatchObject({ title: "Find a note", outputSchema: Find.output });
  expect(find.description).toContain("not-found");
  // a non-object output is wrapped as { result }
  expect(tools.org_example_wire__count.outputSchema).toEqual({
    type: "object",
    properties: { result: { type: "integer" } },
    required: ["result"],
  });

  const found = await mcp(send, "tools/call", { name: find.name, arguments: { id: "n1" } });
  conforms("CallToolResultResponse", found.body);
  expect(found.body.result.structuredContent).toEqual({ id: "n1", text: "First" });
  const counted = await mcp(send, "tools/call", { name: "org_example_wire__count" });
  conforms("CallToolResultResponse", counted.body);
  expect(counted.body.result.structuredContent).toEqual({ result: 1 });

  const missing = await mcp(send, "tools/call", { name: find.name, arguments: { id: "n9" } });
  conforms("CallToolResultResponse", missing.body);
  expect(missing.body.result).toMatchObject({
    isError: true,
    content: [{ type: "text", text: 'No note "n9"' }],
    structuredContent: { code: "not-found", data: { id: "n9" } },
  });
  const refused = await mcp(send, "tools/call", { name: find.name, arguments: { id: "" } });
  conforms("CallToolResultResponse", refused.body);
  expect(refused.body.result).toMatchObject({
    isError: true,
    structuredContent: { code: "invalid-input", data: { problems: [expect.any(Object)] } },
  });
  const broken = await mcp(send, "tools/call", { name: "org_example_wire__broken" });
  conforms("CallToolResultResponse", broken.body);
  expect(broken.body.result).toMatchObject({
    isError: true,
    structuredContent: { code: "internal" },
  });
});

test("testApplication throws a CommandFailure with the code and the data", async () => {
  const app = await testApplication([wire], { owner: "alice" });
  const failure = await app.run(Find, { id: "n9" }).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(failure).toBeInstanceOf(CommandFailure);
  expect(failure).toMatchObject({
    code: "not-found",
    message: 'No note "n9"',
    data: { id: "n9" },
    status: 422,
  });
  await expect(app.run(Find, { id: 1 })).rejects.toMatchObject({ code: "invalid-input" });
});
