// What every application's cross-host scenario uses (statewalker-platform#338, moved from
// apps/platform-model's scripts/scenario.ts and s3-target.ts): the JSON API as requests to an edge,
// development logins, the host's extra storages, an S3 bucket to write to, a PDF to open.

import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { apiPath, type Kind } from "@statewalker/core.host";
import { failureOf } from "@statewalker/core.sdk";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON, checked by the scenarios
type Json = any;

/** A Durable Object's `call(method, args)`, through a host's edge. */
export type Api = (kind: Kind, name: string, method: string, ...args: unknown[]) => Promise<Json>;

/** A host's HTTP entry. */
export type Fetcher = (request: Request) => Promise<Response>;

/** The user a runtime belongs to, by the scenarios' names: "<user>/<name>". */
export const userOf = (runtime: string): string => runtime.split("/")[0] ?? "";

/** Session tokens from an edge's development issuer (POST /auth/dev-login), one per user; from a
 * browser tab's worker, which signs its own page in, at `/auth/local`. */
export function devLogin(
  fetcher: Fetcher,
  path = "/auth/dev-login",
): (user: string) => Promise<string> {
  const tokens = new Map<string, Promise<string>>();
  return (user) => {
    let token = tokens.get(user);
    if (!token) {
      token = fetcher(
        new Request(`http://local${path}`, {
          method: "POST",
          body: JSON.stringify({ user }),
        }),
      ).then(async (res) => ((await res.json()) as { token: string }).token);
      tokens.set(user, token);
    }
    return token;
  };
}

/** A scenario's calls as requests to an edge (@statewalker/core.host/edge): the runtime's public
 * methods, as the runtime's user (the name's first part), and everything it inspects by the debug
 * routes (the edge must serve them: DEBUG_API "1"). */
export const viaFetch =
  (fetcher: Fetcher, login = devLogin(fetcher)): Api =>
  async (kind, name, method, ...args) => {
    const res = await fetcher(
      new Request(`http://local${apiPath(kind, method, name)}`, {
        method: "POST",
        headers: { authorization: `Bearer ${await login(userOf(name))}` },
        body: JSON.stringify({ name, args }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: unknown };
    if (body.error) throw failureOf(body, res.status, method === "run" ? String(args[0]) : method);
    return body.value ?? undefined;
  };

/** `request` to the server at `base`, with the request's own `Host`, which `fetch` never sends: how a
 * browser asks for a public address. A redirect is the answer. */
export const fetchAt = async (base: string, request: Request): Promise<Response> => {
  const { pathname, search, host } = new URL(request.url);
  const body = new Uint8Array(await request.arrayBuffer());
  return new Promise((resolve, reject) => {
    const sent = httpRequest(
      `${base}${pathname}${search}`,
      { method: request.method, headers: { ...Object.fromEntries(request.headers), host } },
      async (res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const c of res) chunks.push(c as Buffer);
          const headers = new Headers();
          for (const [name, value] of Object.entries(res.headers))
            for (const v of [value ?? []].flat()) headers.append(name, v);
          const status = res.statusCode ?? 500;
          const none = request.method === "HEAD" || [204, 205, 304].includes(status);
          resolve(new Response(none ? null : Buffer.concat(chunks), { status, headers }));
        } catch (e) {
          reject(e);
        }
      },
    );
    sent.on("error", reject);
    sent.end(body);
  });
};

/** An S3 bucket a scenario may write under its own prefix. */
export interface S3Target {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** A folder of the bucket for this run (the hosts share the bucket). */
  prefix: string;
  /** Reads an object of the bucket directly (the S3 SDK on the host). */
  object(key: string): Promise<string | undefined>;
}

/** A storage of the host a scenario mounts as a project. */
export interface Mounted {
  backend: string;
  root?: string;
  handle?: string;
  /** Reads a file the way the host sees it (fs on Node, OPFS in a browser), bypassing the platform. */
  onDisk(path: string): Promise<string>;
}

/** A project in a directory of this machine (the `node` backend), emptied first, checked with
 * node:fs. */
export const nodeMount = (dir: string): Mounted => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return {
    backend: "node",
    root: dir,
    onDisk: async (path) => readFileSync(`${dir}/${path}`, "utf8"),
  };
};

/** A one-page PDF saying `line`, all ASCII (so it travels as text), with exact xref offsets. */
export function minimalPdf(line: string): string {
  const stream = `BT /F1 24 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) pdf += `${String(at).padStart(10, "0")} 00000 n \n`;
  return `${pdf}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

/**
 * The S3 bucket a scenario's S3 step uses: `S3_TEST_ENDPOINT` (default a local RustFS,
 * `docker run -d --name rustfs -p 9000:9000 rustfs/rustfs`), its keys `S3_TEST_ACCESS_KEY` /
 * `S3_TEST_SECRET_KEY` (RustFS's `rustfsadmin`), the bucket `platform-model` (made if missing), a
 * prefix per run. Undefined when no endpoint answers: the step is skipped.
 */
export async function s3Target(host: string): Promise<S3Target | undefined> {
  const {
    CreateBucketCommand,
    GetObjectCommand,
    HeadBucketCommand,
    PutBucketCorsCommand,
    S3Client,
  } = await import("@aws-sdk/client-s3");
  const endpoint = process.env.S3_TEST_ENDPOINT ?? "http://127.0.0.1:9000";
  const accessKeyId = process.env.S3_TEST_ACCESS_KEY ?? "rustfsadmin";
  const secretAccessKey = process.env.S3_TEST_SECRET_KEY ?? "rustfsadmin";
  const bucket = "platform-model";
  const client = new S3Client({
    endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket })).catch(async () => {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    });
    // A page's Worker (CellB in a tab) calls the bucket from the page's origin.
    await client
      .send(
        new PutBucketCorsCommand({
          Bucket: bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: ["*"],
                AllowedMethods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
                AllowedHeaders: ["*"],
                ExposeHeaders: ["ETag"],
              },
            ],
          },
        }),
      )
      .catch(() => {});
  } catch (e) {
    console.log(`(no S3 at ${endpoint}: ${(e as Error).name}; the S3 step is skipped)`);
    return undefined;
  }
  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    prefix: `${host}-${Date.now()}`,
    async object(key) {
      try {
        const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return await out.Body?.transformToString();
      } catch {
        return undefined;
      }
    },
  };
}
