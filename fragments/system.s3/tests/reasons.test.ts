// Why a storage does not answer, in plain words: a server answering as S3 does for each mistake,
// opened through the backend itself, so the words follow what the AWS SDK really throws.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Ctx } from "@statewalker/core.sdk";
import { openFiles } from "@statewalker/core.sdk/files";
import { afterEach, expect, test } from "vitest";
import "../src/backend.js";
import { explain, reasonOf } from "../src/reasons.js";

let server: Server | undefined;
afterEach(() => server?.close());

/** A server that answers every request with S3's error `code`. */
async function answering(status: number, code: string): Promise<string> {
  server = createServer((_req, res) => {
    res.writeHead(status, { "content-type": "application/xml" });
    res.end(`<?xml version="1.0"?><Error><Code>${code}</Code><Message>${code}.</Message></Error>`);
  });
  await new Promise<void>((done) => server?.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const failureOf = (endpoint: string): Promise<string> =>
  openFiles(
    {
      backend: "s3",
      s3: { endpoint, region: "us-east-1", bucket: "b", accessKeyId: "k", secretAccessKey: "s" },
    } as never,
    {} as never,
  ).then(
    () => "",
    (e) => String((e as Error).message),
  );

test.each([
  [403, "InvalidAccessKeyId", "keys"],
  [403, "SignatureDoesNotMatch", "keys"],
  [403, "RequestTimeTooSkewed", "clock"],
  [404, "NoSuchBucket", "bucket"],
  [403, "AccessDenied", "denied"],
  [400, "AuthorizationHeaderMalformed", "region"],
])("S3's %i %s is told apart: %s", async (status, code, reason) => {
  expect(reasonOf(await failureOf(await answering(status, code)))).toBe(reason);
});

test("a server that does not answer is told apart, on Node as in a browser and on workerd", async () => {
  expect(reasonOf(await failureOf("http://127.0.0.1:1"))).toBe("silent");
  for (const says of ["TypeError Failed to fetch", "Error Network connection lost."])
    expect(reasonOf(`S3 b at http://x: ${says}`), says).toBe("silent");
});

test("the words name the bucket and the address; what is not told apart is said as it came", async () => {
  const ctx = {
    t: async (_key: string, english: string, params: Record<string, string> = {}) =>
      english.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? ""),
  } as unknown as Ctx;
  const at = { bucket: "photos", endpoint: "https://s3.example" };
  expect(await explain(ctx, at, "NoSuchBucket (HTTP 404)")).toBe(
    "There is no bucket “photos” at https://s3.example.",
  );
  expect(await explain(ctx, at, "SlowDown (HTTP 503)")).toBe("SlowDown (HTTP 503)");
});
