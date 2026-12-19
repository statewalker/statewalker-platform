// PROTOTYPE: a runtime's commands as an MCP server (the consolidated spec's §13, N2), at
// POST /mcp/<user>/<name> (src/hosts/edge.ts), under the caller's token (N1).
//
// MCP's Streamable HTTP transport, the stateless part of it: one JSON-RPC message per POST, a
// JSON reply (no event stream, no session id; GET and DELETE are 405). Methods: `initialize`,
// `ping`, `tools/list` (the runtime's `tools`: its `mcp`-exposed commands with their arguments'
// schemas) and `tools/call` (its `tool`: the arguments are checked, then the command runs).
// Notifications are accepted (202) and ignored.
//
// A refused or failed call is a tool result with `isError` (the agent reads why); an unknown tool
// and a refused listing are JSON-RPC errors.

import type { EntryReply } from "@statewalker/core.app-runtime";

const PROTOCOL = "2025-06-18";

interface Message {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

type Enter = (method: string, args: unknown[]) => Promise<EntryReply>;

const text = (value: unknown) => [{ type: "text", text: JSON.stringify(value ?? null) }];
const failure = (message: string) => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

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

async function answer(message: Message, enter: Enter): Promise<unknown> {
  const { method, params = {} } = message;
  if (method === "initialize")
    return {
      protocolVersion: (params.protocolVersion as string) ?? PROTOCOL,
      capabilities: { tools: {} },
      serverInfo: await serverInfo(enter),
    };
  if (method === "ping") return {};
  if (method === "tools/list") {
    const reply = await enter("tools", []);
    if ("status" in reply) throw Object.assign(new Error(reply.error), { code: -32001 });
    return { tools: reply.value };
  }
  if (method === "tools/call") {
    let reply: EntryReply;
    try {
      reply = await enter("tool", [params.name, params.arguments ?? {}]);
    } catch (e) {
      return failure((e as Error).message);
    }
    if ("status" in reply && reply.status === 404)
      throw Object.assign(new Error(reply.error), { code: -32602 });
    if ("status" in reply) return failure(reply.error);
    const value = (reply.value as { result?: unknown }).result; // the runtime's ToolReply
    return {
      content: text(value),
      ...(value && typeof value === "object" && !Array.isArray(value)
        ? { structuredContent: value }
        : {}),
    };
  }
  throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
}

/** Answers one MCP request; `enter` runs a public method of the runtime under the token. */
export async function mcp(request: Request, enter: Enter): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  let message: Message;
  try {
    message = (await request.json()) as Message;
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 },
    );
  }
  if (message.id === undefined) return new Response(null, { status: 202 }); // a notification
  try {
    return Response.json({ jsonrpc: "2.0", id: message.id, result: await answer(message, enter) });
  } catch (e) {
    const { code = -32603, message: text } = e as Error & { code?: number };
    return Response.json({ jsonrpc: "2.0", id: message.id, error: { code, message: text } });
  }
}
