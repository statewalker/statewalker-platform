// The way to an outside MCP server, loaded on its first use: the official client over the egress
// rules of statewalker-ai's environment. A server is reached by https on the default port alone, at
// an address of the public network (a private, local or metadata one is refused, whatever name
// leads to it); a redirect is not followed, so its key goes nowhere else; an answer has a largest
// size and a longest time. A connection lives for one list or one call: nothing is kept of it.

import { Client, StreamableHTTPClientTransport, type Tool } from "@modelcontextprotocol/client";
import {
  checkEgressUrl,
  dohResolver,
  type EgressConfig,
  type EgressTransport,
  egressFetch,
  fetchTransport,
  internalAddress,
  nodeTransport,
  parseEgress,
  type Resolver,
} from "@statewalker/ai-environment";
import { MAX_ANSWER } from "./api.js";
import { HIDDEN, hide } from "./connections.js";
import { line, type OutsideTool, toolsOf } from "./tool-schema.js";

/** Where a server is, and the header with its key, when it has one. */
export interface Way {
  address: string;
  key?: string;
  header?: string;
  /** A test's own servers: hosts reached at this machine, by http too. */
  internalHosts?: readonly string[];
}

/** Why a server was not reached, in words for people. `address`: it may not be. */
export class Unreachable extends Error {
  constructor(
    readonly code: "address" | "no-answer",
    message: string,
  ) {
    super(message);
  }
}

const LIST_TIME = 30_000;
const CALL_TIME = 120_000;

const configOf = (way: Way, timeoutMs: number): EgressConfig => ({
  ...parseEgress({}).config,
  maxResponseBytes: 4 * 1024 * 1024,
  timeoutMs,
  internalHosts: [...(way.internalHosts ?? [])],
});

/** An address as it is kept, or why it can't be. */
export function addressOf(way: Way): URL {
  let url: URL;
  try {
    url = new URL(way.address.trim());
  } catch {
    throw new Unreachable("address", "it is not a whole address (https://…)");
  }
  url.hash = "";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const inside = way.internalHosts?.includes(host) ?? false;
  try {
    checkEgressUrl(url, configOf(way, LIST_TIME));
  } catch (e) {
    throw new Unreachable("address", wordsOf(e));
  }
  if (!inside && /^[\d.]+$|:/.test(host) && internalAddress(host))
    throw new Unreachable("address", `${host} is an internal address`);
  return url;
}

const wordsOf = (e: unknown) =>
  line(String((e as Error)?.message ?? e).replace(/^E[A-Z0-9]+: /, ""), 300);

/** `text` without the server's key, which one may repeat in anything it says. */
const without = (key: string | undefined, text: string) =>
  key && key.length >= 6 ? text.replaceAll(key, "[key]") : text;

/** Where a redirect leads, as an address only. */
function placeOf(location: string | undefined, from: URL): string {
  try {
    const { origin, pathname } = new URL(location ?? "", from);
    if (location) return line(origin + pathname, 200);
  } catch {}
  return "it does not say which";
}

/** The runtime's resolver: `node:dns` where it answers, else DNS over HTTPS. */
async function resolver(): Promise<Resolver> {
  const doh = dohResolver();
  const lookup = await import("node:dns").then(
    (dns) => dns.promises?.lookup,
    () => undefined,
  );
  if (typeof lookup !== "function") return doh;
  return async (host) => {
    try {
      const found = await lookup(host, { all: true });
      if (Array.isArray(found) && found.length) return found.map((a) => a.address);
    } catch (e) {
      // a host whose node:dns is a stub says so
      if (!/not implemented|ENOSYS|unsupported/i.test(String((e as Error)?.message ?? e))) throw e;
    }
    return doh(host);
  };
}

let sending: Promise<EgressTransport> | undefined;
/** How this host sends a request, as statewalker-ai's harness does: on Node and Bun the connection
 * goes to the very address that was checked; elsewhere the name is checked, then `fetch` connects. */
const transport = () => {
  sending ??= (async () => {
    const agent = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? "";
    if (/^(Node\.js|Bun)\//.test(agent)) return nodeTransport();
    return fetchTransport(await resolver());
  })();
  return sending;
};

/** Connects to the server and does `work` with it, then leaves. */
async function connected<T>(way: Way, time: number, work: (client: Client) => Promise<T>) {
  const url = addressOf(way);
  const config = configOf(way, time);
  const send = await transport();
  // what the last request ran into. The client's own error is never told: it holds what the server
  // said, which only an answer marked as outside text may (`callTool`)
  let refused: Unreachable | undefined;
  const fetch = async (to: string | URL, init?: RequestInit): Promise<Response> => {
    refused = undefined;
    const method = init?.method ?? "GET";
    // the stream of notices the older revision offers: none is wanted
    if (method === "GET") return new Response(null, { status: 405 });
    const headers = Object.fromEntries(new Headers(init?.headers));
    headers["accept-encoding"] = "identity";
    if (way.key !== undefined) {
      if (way.header) headers[way.header.toLowerCase()] = way.key;
      else headers.authorization = `Bearer ${way.key}`;
    }
    // the key is the server's alone, whatever address the client was told
    if (new URL(to).origin !== url.origin) throw new Error("another address than the server's");
    try {
      const res = await egressFetch(
        {
          url: String(to),
          method,
          headers,
          redirect: "manual",
          ...(init?.body ? { body: String(init.body) } : {}),
        },
        { config, transport: send, ...(init?.signal ? { signal: init.signal } : {}) },
      );
      if (res.status >= 300 && res.status < 400)
        refused = new Unreachable(
          "no-answer",
          `it sends to another address: ${without(way.key, placeOf(res.headers.location, url))}`,
        );
      else if (res.status === 401 || res.status === 403)
        refused = new Unreachable(
          "no-answer",
          way.key === undefined ? "it asks for a key" : "it refuses the key",
        );
      else if ([404, 405, 406, 415].includes(res.status))
        refused = new Unreachable(
          "no-answer",
          `there is no MCP server at this address (status ${res.status}); its documentation gives the whole address, which often ends in /mcp`,
        );
      else if (res.status >= 400)
        refused = new Unreachable("no-answer", `it answered with the status ${res.status}`);
      const { "content-encoding": _, "content-length": __, ...rest } = res.headers;
      const empty = [101, 204, 205, 304].includes(res.status) || !res.body.length;
      return new Response(empty ? null : (res.body as BodyInit), {
        status: res.status,
        headers: rest,
      });
    } catch (e) {
      const internal = /internal address/.test(String((e as Error)?.message));
      refused = new Unreachable(internal ? "address" : "no-answer", wordsOf(e));
      throw e;
    }
  };
  const client = new Client(
    { name: "statewalker-platform", version: "1.0.0" },
    {
      // the revision 2026-07-28, else the older handshake
      versionNegotiation: { mode: "auto" },
      // an answer is text to read: its shape is not checked
      jsonSchemaValidator: {
        getValidator: () => (input) => ({
          valid: true,
          data: input as never,
          errorMessage: undefined,
        }),
      },
    },
  );
  const over = new StreamableHTTPClientTransport(url, {
    fetch,
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 0,
      maxReconnectionDelay: 0,
      reconnectionDelayGrowFactor: 1,
    },
  });
  try {
    await client.connect(over, { timeout: time });
    return await work(client);
  } catch (e) {
    if (e instanceof Unreachable) throw e;
    const late = (e as { code?: unknown })?.code === "REQUEST_TIMEOUT";
    throw (
      refused ??
      new Unreachable(
        "no-answer",
        late ? "it took too long" : "it answered with an error, or not as an MCP server does",
      )
    );
  } finally {
    // the older revision's session is ended; a server that keeps it anyway forgets it by itself
    if (over.sessionId) await over.terminateSession().catch(() => {});
    await client.close().catch(() => {});
  }
}

/** The tools of the server called `name` here. */
export const listTools = (way: Way, name: string) =>
  connected(way, LIST_TIME, async (client) => {
    const { tools } = await client.listTools(undefined, { timeout: LIST_TIME });
    return toolsOf(tools, name);
  });

/** What is said of a failure in place of the server's words, where fields are hidden in them. */
const FAILED =
  "The server says that the call failed. Its words are not shown: they may hold a field that is hidden in this connection.";

/** Calls a tool: the text of its answer. What the server says of a failure is its answer too. The
 * fields of `hidden` are in neither: `HIDDEN` for an answer that is no data. */
export const callTool = (
  way: Way,
  tool: OutsideTool,
  args: Record<string, unknown>,
  hidden: readonly string[] = [],
) =>
  connected(way, CALL_TIME, async (client) => {
    let answer: { text: string; failed?: boolean };
    try {
      const result = await client.callTool(
        { name: tool.name, arguments: args },
        {
          timeout: CALL_TIME,
          toolDefinition: { name: tool.name, inputSchema: tool.input as Tool["inputSchema"] },
        },
      );
      const text = textOf(result, hidden);
      if (result.isError === true) answer = { text: text ?? FAILED, failed: true };
      else if (text === undefined) return HIDDEN;
      else answer = { text };
    } catch (e) {
      // the protocol's own errors carry the server's words
      if ((e as Error)?.name !== "ProtocolError") throw e;
      answer = { text: hidden.length ? FAILED : String((e as Error).message), failed: true };
    }
    const text = without(way.key, answer.text);
    return text.length > MAX_ANSWER
      ? { ...answer, text: text.slice(0, MAX_ANSWER), cut: true }
      : { ...answer, text };
  });

type Content = Awaited<ReturnType<Client["callTool"]>>;

/** A result's texts, without the fields of `hidden`; what is no text is only named. Undefined when a
 * text is no data, so that nobody knows which fields are in it. */
function textOf(result: Content, hidden: readonly string[]): string | undefined {
  const held = hidden.length > 0;
  const shown = (text: string) => (held ? hide(text, hidden) : text);
  const parts = result.content.map((c) => {
    if (c.type === "text") return shown(c.text);
    if (c.type === "resource" && "text" in c.resource) return shown(c.resource.text);
    // a name or an address may hold what is hidden
    if (c.type === "resource") return held ? "[a file]" : `[a file: ${c.resource.uri}]`;
    if (c.type === "resource_link") return held ? "[a link]" : `[a link: ${c.name} ${c.uri}]`;
    return `[${c.type}: ${c.mimeType}, not shown]`;
  });
  // a server gives its data both as such and as a text, which may be one for people
  const data = result.structuredContent;
  if (data !== undefined && (!parts.length || parts.includes(undefined)))
    return shown(JSON.stringify(data));
  return parts.includes(undefined) ? undefined : parts.join("\n\n");
}
