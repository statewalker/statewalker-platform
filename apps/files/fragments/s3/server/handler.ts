// The S3 fragment's server half, as a fetch handler (statewalker/statewalker-root#611). Its
// connections come only from its env: the host gives it the vault's `S3_CONNECTION_<ID>` secrets
// as bindings (system.profile's secret family, statewalker-root#265), each the whole connection as
// JSON with its secret key. A request never names an endpoint, a bucket or a key.
//
//   GET  /connections            → 200 { connections: [{ id, error? }] }: the connections it has
//                                  a secret for (no secret, no endpoint)
//   GET  /status/<id>            → 200 { ok: true } or { ok: false, error }: one listing of the
//                                  bucket under the prefix, with the stored key
//   *    /connections/<id>/…     → the connection's bucket as a FilesApi over HTTP
//                                  (webrun-files-http's server stub, basePath `/connections/<id>`)
//   anything else                → 404
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { newServerStub } from "@statewalker/webrun-files-http";
import { S3FilesApi } from "@statewalker/webrun-files-s3";
import {
  connectionIdOf,
  parseSecret,
  type S3ConnectionSecret,
  SECRET_FAMILY,
} from "../shared/connection.js";
import { installDomParser } from "./dom-parser.js";

/** The env the host gives the server half: secrets (and other bindings) by name. */
export type S3Env = Readonly<Record<string, unknown>>;

export interface S3HandlerOptions {
  /** The S3 client of a connection; an `S3Client` on its endpoint by default. */
  readonly clientOf?: (secret: S3ConnectionSecret) => S3Client;
}

interface Connection {
  readonly id: string;
  readonly secret?: S3ConnectionSecret;
  /** Why its secret cannot be used (not JSON, a field missing). */
  readonly error?: string;
  stub?: (request: Request) => Promise<Response>;
  client?: S3Client;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

/** The default client: the connection's endpoint, region, key and addressing style. */
export function s3ClientOf(secret: S3ConnectionSecret): S3Client {
  return new S3Client({
    endpoint: secret.endpoint,
    region: secret.region,
    forcePathStyle: secret.pathStyle,
    credentials: { accessKeyId: secret.accessKeyId, secretAccessKey: secret.secretAccessKey },
    // Checksums only where the operation requires one: S3-compatible stores differ on the rest.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

/** The connections the env holds, by id. */
function connectionsOf(env: S3Env): Map<string, Connection> {
  const connections = new Map<string, Connection>();
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith(`${SECRET_FAMILY}_`) || typeof value !== "string") continue;
    const id = connectionIdOf(name);
    if (!id) continue;
    try {
      connections.set(id, { id, secret: parseSecret(value) });
    } catch (error) {
      connections.set(id, {
        id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return connections;
}

/** The server half's handler over `env`; requests arrive with the fragment's prefix stripped. */
export function createS3Handler(
  env: S3Env,
  options: S3HandlerOptions = {},
): (request: Request) => Promise<Response> {
  // In a browser's Worker the SDK's XML parser needs a DOMParser (server/dom-parser.ts).
  installDomParser();
  const connections = connectionsOf(env);
  const clientOf = options.clientOf ?? s3ClientOf;
  const clientFor = (connection: Connection & { secret: S3ConnectionSecret }) => {
    connection.client ??= clientOf(connection.secret);
    return connection.client;
  };
  const usable = (id: string) => {
    const connection = connections.get(id);
    if (!connection) return { error: json({ error: `no connection ${JSON.stringify(id)}` }, 404) };
    if (!connection.secret)
      return { error: json({ error: connection.error ?? "unusable connection" }, 409) };
    return { connection: connection as Connection & { secret: S3ConnectionSecret } };
  };

  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/connections" || pathname === "/connections/") {
      if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
      return json({
        connections: [...connections.values()]
          .map((c) => (c.error ? { id: c.id, error: c.error } : { id: c.id }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      });
    }
    const status = /^\/status\/([^/]+)$/.exec(pathname);
    if (status) {
      if (request.method !== "GET") return json({ error: "method not allowed" }, 405);
      const found = usable(decodeURIComponent(status[1] as string));
      if (found.error) return found.error;
      const { secret } = found.connection;
      try {
        const prefix = secret.prefix.replace(/^\/+|\/+$/g, "");
        await clientFor(found.connection).send(
          new ListObjectsV2Command({
            Bucket: secret.bucket,
            MaxKeys: 1,
            ...(prefix ? { Prefix: `${prefix}/` } : {}),
          }),
        );
        return json({ ok: true });
      } catch (error) {
        return json({ ok: false, error: describe(error) });
      }
    }
    const files = /^\/connections\/([^/]+)(\/.*)?$/.exec(pathname);
    if (files) {
      const id = decodeURIComponent(files[1] as string);
      const found = usable(id);
      if (found.error) return found.error;
      const connection = found.connection;
      connection.stub ??= newServerStub({
        fs: new S3Files({
          client: clientFor(connection),
          bucket: connection.secret.bucket,
          ...(connection.secret.prefix ? { prefix: connection.secret.prefix } : {}),
        }),
        basePath: `/connections/${encodeURIComponent(id)}`,
      });
      return connection.stub(request);
    }
    return json({ error: "not found" }, 404);
  };
}

/**
 * S3FilesApi, except that a write of no chunks creates an empty file, as every other FilesApi
 * does (S3FilesApi sends no request then): the Explorer's New File writes no bytes.
 */
class S3Files extends S3FilesApi {
  override write(
    path: string,
    content: Parameters<S3FilesApi["write"]>[1],
  ): ReturnType<S3FilesApi["write"]> {
    async function* atLeastOne() {
      let any = false;
      for await (const chunk of content) {
        any = true;
        yield chunk;
      }
      if (!any) yield new Uint8Array(0);
    }
    return super.write(path, atLeastOne());
  }
}

/** An S3 error as a line: its name and message (the SDK's `$metadata` left out). */
function describe(error: unknown): string {
  if (error instanceof Error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    const message = error.message && error.message !== "UnknownError" ? error.message : "";
    return [error.name, status ? `(HTTP ${status})` : "", message].filter(Boolean).join(" ");
  }
  return String(error);
}
