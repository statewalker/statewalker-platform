// A runtime's commands as an MCP server (the consolidated spec's §13, N2), at
// POST /mcp/<user>/<name> (src/hosts/edge.ts), under the caller's token (N1), speaking MCP
// 2026-07-28 (ADR agent-and-ui-protocols, decision 9; statewalker/statewalker-root#921).
//
// The Streamable HTTP transport of 2026-07-28, whose core is stateless: one JSON-RPC message per
// POST, a JSON reply (no event stream, no session; GET and DELETE are 405). No handshake: every
// request carries its protocol version and the client's capabilities in `params._meta`, and its
// version, method and (for `tools/call`) tool name in the `MCP-Protocol-Version`, `Mcp-Method` and
// `Mcp-Name` headers, which must match the body. Methods: `server/discover` (the versions, the
// capabilities, the server's name, and the runtime's `instructions` for agents), `tools/list` (the runtime's `tools`: its `mcp`-exposed
// commands with their arguments' schemas) and `tools/call` (its `tool`: the arguments are checked,
// the workspace's AgentGate passes the call, then the command runs). Every result has its
// `resultType` and names the server in `_meta`: the runtime's application (its id, title and
// version, from the runtime's `card`), never the platform (statewalker/statewalker-root#917). A
// 2025 client's `initialize` is told the versions spoken here. Notifications are accepted (202)
// and ignored.
//
// A tool's questions (`ask-user`, an approval under Ask) are multi-round-trip requests: when the
// client declares elicitation, the runtime's `tool` may end the call with questions and a sealed
// state; they go back as an `input_required` result, each question an `elicitation/create` form,
// the state as `requestState`, and the client's retry brings `inputResponses` and the state to the
// runtime, which runs the call again with them. A client without elicitation is asked nothing in
// band: the command asks on the page, as before.
//
// A result is `structuredContent` too (a non-object result as `{ result }` when the tool's
// `outputSchema` wraps it). A refused or failed call is a tool result with `isError`: its message
// as text and `structuredContent: { code, data }` (ADR fragment-declaration-api, point 10;
// statewalker/statewalker-root#1006), the agent reads why and of what kind; an unknown tool, a bad
// request state and a refused listing are JSON-RPC errors.

import type { EntryReply } from "../index.js";
import { jsonOf, TooLong } from "./body.js";

/** The protocol versions this server speaks. */
export const PROTOCOL_VERSIONS = ["2026-07-28"] as const;

const META = {
  version: "io.modelcontextprotocol/protocolVersion",
  capabilities: "io.modelcontextprotocol/clientCapabilities",
  server: "io.modelcontextprotocol/serverInfo",
  client: "io.modelcontextprotocol/clientInfo",
} as const;

/** What a client may choose its tool list to hold (`ToolsChoice`). */
const CHOICES = ["find", "all"];

/** MCP's error codes (the specification's schema). */
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_PROTOCOL_VERSION = -32022;

interface Message {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

type Enter = (method: string, args: unknown[]) => Promise<EntryReply>;
type Json = Record<string, unknown>;

/** A JSON-RPC error with its HTTP status. */
class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly status = 200,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const text = (value: unknown) => [{ type: "text", text: JSON.stringify(value ?? null) }];
/** A failed call: its message as text, its code and data as `structuredContent`. */
const failure = (message: string, code: string, data?: unknown) => ({
  resultType: "complete",
  content: [{ type: "text", text: message }],
  structuredContent: { code, ...(data !== undefined ? { data } : {}) },
  isError: true,
});

/** The code of a refusal with no code of its own, by its status. */
const CODES: Record<number, string> = {
  400: "bad-request",
  401: "unauthenticated",
  403: "forbidden",
  404: "not-found",
};

/** The server's name: its runtime's application (its id, title and version, from the runtime's
 * `card`), never the platform's (statewalker/statewalker-root#917). */
async function serverInfo(enter: Enter) {
  const reply = await enter("card", []).catch(() => undefined);
  const card =
    reply && !("status" in reply)
      ? (reply.value as { title?: string; app?: { id?: string; version?: string } })
      : undefined;
  if (!card?.app?.id) return { name: "app-runtime", version: "0.0.0" };
  return {
    name: card.app.id,
    ...(card.title ? { title: card.title } : {}),
    version: card.app.version ?? "0.0.0",
  };
}

/** A header value in the transport's Base64 sentinel form (`=?base64?…?=`), decoded. */
function headerValue(value: string | null): string | null {
  const m = value && /^=\?base64\?(.*)\?=$/.exec(value);
  if (!m) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(m[1] ?? ""), (c) => c.charCodeAt(0)));
  } catch {
    throw new RpcError(HEADER_MISMATCH, "Header mismatch: Mcp-Name is not valid Base64", 400);
  }
}

/** The checks of a request's version, `_meta` and headers (the transport's server validation). */
function check(request: Request, message: Message) {
  const params = isObject(message.params) ? message.params : {};
  const meta = isObject(params._meta) ? params._meta : undefined;
  const version = meta?.[META.version];
  if (typeof version !== "string" || !isObject(meta?.[META.capabilities]))
    throw new RpcError(
      INVALID_PARAMS,
      `Invalid params: _meta needs "${META.version}" and "${META.capabilities}"`,
      400,
    );
  const header = request.headers.get("mcp-protocol-version");
  if (header !== version)
    throw new RpcError(
      HEADER_MISMATCH,
      `Header mismatch: MCP-Protocol-Version ${header ? `'${header}'` : "is missing, and"} does not match the body's '${version}'`,
      400,
    );
  if (!(PROTOCOL_VERSIONS as readonly string[]).includes(version))
    throw new RpcError(UNSUPPORTED_PROTOCOL_VERSION, "Unsupported protocol version", 400, {
      supported: [...PROTOCOL_VERSIONS],
      requested: version,
    });
  const method = request.headers.get("mcp-method");
  if (method !== message.method)
    throw new RpcError(
      HEADER_MISMATCH,
      `Header mismatch: Mcp-Method ${method ? `'${method}'` : "is missing, and"} does not match the body's '${message.method}'`,
      400,
    );
  if (message.method === "tools/call") {
    const name = headerValue(request.headers.get("mcp-name"));
    if (name !== params.name)
      throw new RpcError(
        HEADER_MISMATCH,
        `Header mismatch: Mcp-Name ${name ? `'${name}'` : "is missing, and"} does not match the body's '${String(params.name)}'`,
        400,
      );
  }
  return { params, capabilities: meta?.[META.capabilities] as Json };
}

/** Whether the client takes form elicitations (an empty `elicitation` means form). */
const elicits = (capabilities: Json) => {
  const e = capabilities.elicitation;
  return isObject(e) && (isObject(e.form) || !isObject(e.url));
};

/** A runtime's question as an `elicitation/create` form: its fields as text answers; none, a
 * request to accept or decline. */
function elicitation(q: { title?: string; message?: string; fields?: string[] }) {
  const fields = Array.isArray(q.fields) ? q.fields.map(String) : [];
  return {
    method: "elicitation/create",
    params: {
      mode: "form",
      message: [q.title, q.message].filter(Boolean).join(": "),
      requestedSchema: {
        type: "object",
        properties: Object.fromEntries(fields.map((f) => [f, { type: "string", title: f }])),
        ...(fields.length ? { required: fields } : {}),
      },
    },
  };
}

/** The client's `inputResponses` (ElicitResults) as the runtime's answers. */
function answersOf(responses: unknown) {
  if (responses === undefined) return undefined;
  if (!isObject(responses))
    throw new RpcError(INVALID_PARAMS, "Invalid params: inputResponses is not an object", 400);
  return Object.fromEntries(
    Object.entries(responses).map(([key, r]) => {
      const action = isObject(r) ? r.action : undefined;
      if (action !== "accept" && action !== "decline" && action !== "cancel")
        throw new RpcError(
          INVALID_PARAMS,
          `Invalid params: inputResponses.${key} is not an elicitation's result`,
          400,
        );
      if (action !== "accept") return [key, { accepted: false }];
      const content = isObject(r) && isObject(r.content) ? r.content : {};
      return [
        key,
        {
          accepted: true,
          values: Object.fromEntries(
            Object.entries(content).map(([k, v]) => [
              k,
              Array.isArray(v) ? v.map(String).join(", ") : String(v),
            ]),
          ),
        },
      ];
    }),
  );
}

async function callTool(params: Json, capabilities: Json, enter: Enter): Promise<Json> {
  if (typeof params.name !== "string")
    throw new RpcError(INVALID_PARAMS, "Invalid params: name is not a string", 400);
  if (params.arguments !== undefined && !isObject(params.arguments))
    throw new RpcError(INVALID_PARAMS, "Invalid params: arguments is not an object", 400);
  const args: unknown[] = [params.name, params.arguments ?? {}];
  let input: Json | null = null;
  // in band only for a client that takes elicitations (the spec: never ask what it cannot answer)
  if (elicits(capabilities)) {
    const answers = answersOf(params.inputResponses);
    const state = params.requestState;
    if (state !== undefined && typeof state !== "string")
      throw new RpcError(INVALID_PARAMS, "Invalid params: requestState is not a string", 400);
    input = { ...(answers ? { answers } : {}), ...(state !== undefined ? { state } : {}) };
  }
  // what the client calls itself, for the person who is told what it did
  const info = isObject(params._meta) ? params._meta[META.client] : undefined;
  const client = isObject(info)
    ? [info.title, info.name].find((n) => n && typeof n === "string")
    : undefined;
  if (input || client) args.push(input);
  if (client) args.push(client);
  let reply: EntryReply;
  try {
    reply = await enter("tool", args);
  } catch (e) {
    return failure((e as Error).message, "internal");
  }
  // a command's failure (its code: invalid-input, a declared one, internal) is the tool's result
  if ("status" in reply && reply.failure)
    return failure(reply.failure.message, reply.failure.code, reply.failure.data);
  if ("status" in reply && reply.status === 404) throw new RpcError(INVALID_PARAMS, reply.error);
  // a refused request (a bad request state) is invalid params
  if ("status" in reply && reply.status === 400)
    throw new RpcError(INVALID_PARAMS, `Invalid params: ${reply.error}`, 400);
  if ("status" in reply) return failure(reply.error, CODES[reply.status] ?? "internal");
  const out = reply.value as { result?: unknown; wrapped?: boolean; asks?: Json; state?: string };
  if (out.asks && typeof out.state === "string")
    return {
      resultType: "input_required",
      inputRequests: Object.fromEntries(
        Object.entries(out.asks).map(([key, q]) => [key, elicitation(q as Json)]),
      ),
      requestState: out.state,
    };
  const value = out.result;
  const structured = out.wrapped ? { result: value ?? null } : value;
  return {
    resultType: "complete",
    content: text(value),
    ...(isObject(structured) ? { structuredContent: structured } : {}),
  };
}

async function answer(request: Request, message: Message, enter: Enter): Promise<Json> {
  // what the client's tool list holds, when it says so itself
  const choice = CHOICES.find((c) => c === new URL(request.url).searchParams.get("tools"));
  const { params, capabilities } = check(request, message);
  if (message.method === "server/discover") {
    // help, never a condition: a server that can't give its instructions is still discovered
    const reply = await enter("instructions", choice ? [choice] : []).catch(() => undefined);
    const told = reply && !("status" in reply) ? reply.value : undefined;
    return {
      resultType: "complete",
      supportedVersions: [...PROTOCOL_VERSIONS],
      capabilities: { tools: {} },
      ...(typeof told === "string" && told ? { instructions: told } : {}),
      // what a caller is served depends on their token: no shared cache keeps it
      ttlMs: 0,
      cacheScope: "private",
    };
  }
  if (message.method === "tools/list") {
    const reply = await enter("tools", [choice ?? "theirs"]);
    if ("status" in reply) throw new RpcError(INVALID_REQUEST, reply.error);
    return { resultType: "complete", tools: reply.value, ttlMs: 0, cacheScope: "private" };
  }
  if (message.method === "tools/call") return callTool(params, capabilities, enter);
  throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${message.method}`, 404);
}

const error = (id: Message["id"] | null, e: RpcError) =>
  Response.json(
    {
      jsonrpc: "2.0",
      ...(id !== null && id !== undefined ? { id } : {}),
      error: {
        code: e.code,
        message: e.message,
        ...(e.data !== undefined ? { data: e.data } : {}),
      },
    },
    { status: e.status },
  );

/** Answers one MCP request; `enter` runs a public method of the runtime under the token. */
export async function mcp(request: Request, enter: Enter): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  let message: Message;
  try {
    message = (await jsonOf(request)) as Message;
  } catch (e) {
    if (e instanceof TooLong) throw e;
    return error(null, new RpcError(PARSE_ERROR, "Parse error", 400));
  }
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string")
    return error(null, new RpcError(INVALID_REQUEST, "Invalid request", 400));
  if (message.id === undefined) return new Response(null, { status: 202 }); // a notification
  // a 2025 client's handshake: the versions spoken here, its only way to tell its user
  if (message.method === "initialize")
    return error(
      message.id,
      new RpcError(
        UNSUPPORTED_PROTOCOL_VERSION,
        `Unsupported protocol version: this server speaks MCP ${PROTOCOL_VERSIONS.join(", ")}, without initialize`,
        400,
        {
          supported: [...PROTOCOL_VERSIONS],
          requested: String((message.params as Json | undefined)?.protocolVersion ?? ""),
        },
      ),
    );
  try {
    const [result, server] = await Promise.all([
      answer(request, message, enter),
      serverInfo(enter),
    ]);
    const meta = isObject(result._meta) ? result._meta : {};
    return Response.json({
      jsonrpc: "2.0",
      id: message.id,
      result: { ...result, _meta: { ...meta, [META.server]: server } },
    });
  } catch (e) {
    if (e instanceof RpcError) return error(message.id, e);
    return error(message.id, new RpcError(INTERNAL_ERROR, (e as Error).message));
  }
}
