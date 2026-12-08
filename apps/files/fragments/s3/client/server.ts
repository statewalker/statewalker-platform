// The S3 fragment's server half, as the client half reaches it: the client API's
// `servers.of("org.statewalker.fragment-s3")` (the fragment's own, at `<app base>fragments/<id>/`). Each
// connection's files are a webrun-files-http client stub over it; nothing names an endpoint or
// a key here, the server half takes both from its own env.
import { type ClientServer, servers } from "@statewalker/client.core";
import type { FilesApi } from "@statewalker/webrun-files";
import { newClientStub } from "@statewalker/webrun-files-http";
import { S3 } from "./i18n.js";

/** A connection the server half has a secret for. */
export interface ServedConnection {
  readonly id: string;
  /** Why its secret cannot be used. */
  readonly error?: string;
}

/** The fragment's server half, or undefined when the page runs none. */
export function s3Server(): ClientServer | undefined {
  try {
    const server = servers.of(S3);
    return server.available() ? server : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A `fetch` taking full requests (as the client stub makes them) to the server half: the path
 * relative to its base, the body read whole (part sizes are bounded by the server stub).
 */
export function serverFetch(server: ClientServer): (request: Request) => Promise<Response> {
  return async (request) => {
    if (!request.url.startsWith(server.base))
      throw new Error(`${request.url} is outside ${server.base}`);
    const path = request.url.slice(server.base.length);
    const body =
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : await request.arrayBuffer();
    return server.fetch(path, {
      method: request.method,
      headers: request.headers,
      ...(body === undefined ? {} : { body }),
      signal: request.signal,
    });
  };
}

/** The connections the server half serves now. */
export async function servedConnections(server: ClientServer): Promise<ServedConnection[]> {
  const response = await server.fetch("connections");
  if (!response.ok)
    throw Object.assign(new Error(`${response.status} ${await response.text()}`), {
      status: response.status,
    });
  return ((await response.json()) as { connections: ServedConnection[] }).connections;
}

/** One listing of the connection's bucket with its stored key. */
export async function connectionStatus(
  server: ClientServer,
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const response = await server.fetch(`status/${encodeURIComponent(id)}`);
  if (response.status === 404) return { ok: false, error: "not loaded" };
  const body = (await response.json()) as { ok?: boolean; error?: string };
  return response.ok
    ? { ok: body.ok === true, ...(body.error ? { error: body.error } : {}) }
    : { ok: false, error: body.error ?? String(response.status) };
}

/** A connection's files: a client stub at `<base>connections/<id>/`. */
export function connectionFiles(server: ClientServer, id: string): Promise<FilesApi> {
  return newClientStub({
    baseUrl: `${server.base}connections/${encodeURIComponent(id)}/`,
    fetch: serverFetch(server),
    // `POST ?op=` for mkdir, copy and move: the target as a path, never a URL.
    methods: "post",
    upload: "chunked",
  });
}
