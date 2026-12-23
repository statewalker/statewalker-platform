// Why a storage does not answer, in plain words: a server answering as S3 does for each mistake,
// opened through the backend itself, so the words follow what the AWS SDK really throws.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Ctx, Mount } from "@statewalker/core.sdk";
import { openFiles } from "@statewalker/core.sdk/files";
import { afterEach, expect, test } from "vitest";
import "../src/backend.js";
import { TestConnection } from "../src/api.js";
import { test as check } from "../src/commands.js";
import fragment from "../src/index.js";
import { explain, reasonOf } from "../src/reasons.js";
import { views } from "../src/views.js";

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

const t = async (_key: string, english: string, params: Record<string, string> = {}) =>
  english.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? "");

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
  for (const says of [
    "TypeError Failed to fetch",
    "TypeError Load failed",
    "Error Network connection lost.",
    "AggregateError ECONNREFUSED",
  ])
    expect(reasonOf(`S3 b at http://x: ${says}`), says).toBe("silent");
});

test("the words name the bucket and the address; what is not told apart is said as it came", async () => {
  const ctx = { t } as unknown as Ctx;
  const at = { bucket: "photos", endpoint: "https://s3.example" };
  expect(await explain(ctx, at, "NoSuchBucket (HTTP 404)")).toBe(
    "There is no bucket “photos” at https://s3.example.",
  );
  expect(await explain(ctx, at, "SlowDown (HTTP 503)")).toBe("SlowDown (HTTP 503)");
});

const EMPTY = "<ListBucketResult><Name>photos</Name></ListBucketResult>";

/** A storage that answered when it was opened, and whose every later listing is S3's 403 `code`. */
async function failingLater(code: string) {
  let opened = false;
  server = createServer((_req, res) => {
    res.writeHead(opened ? 403 : 200, { "content-type": "application/xml" });
    res.end(opened ? `<Error><Code>${code}</Code><Message>No such key.</Message></Error>` : EMPTY);
    opened = true;
  });
  await new Promise<void>((done) => server?.listen(0, "127.0.0.1", done));
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const s3 = { endpoint, region: "r", bucket: "photos", accessKeyId: "k", secretAccessKey: "s" };
  const files = await openFiles({ backend: "s3", s3 } as never, {} as never);
  return {
    name: "s3-photos",
    options: { title: "Photos", files: { backend: "s3", s3 } },
    require: () => ({ files }),
  } as unknown as Mount;
}

test("a storage that fails after it was opened: its reason in the notification and on the page, S3's own line kept", async () => {
  const mount = await failingLater("InvalidAccessKeyId");
  const said = "InvalidAccessKeyId (HTTP 403) No such key.";
  const words = "The access key ID or the secret access key is wrong.";
  expect(await check(mount)).toEqual({ ok: false, error: said });

  const notes: unknown[][] = [];
  const ctx = {
    t,
    workspace: { mounts: () => [mount] },
    get: () => ({ notify: (...note: unknown[]) => notes.push(note) }),
  } as unknown as Ctx;
  const command = (fragment.contributes ?? []).find(
    (c) => c.kind === "command" && c.id === TestConnection.id,
  );
  if (command?.kind !== "command") throw new Error("No TestConnection");
  // the command answers what S3 said; the person reads the reason
  expect(await command.run(ctx, { id: "photos" })).toEqual({ ok: false, error: said });
  expect(notes).toEqual([["error", `S3 storage "photos": ${words}`]]);

  const page = { data: {} as Record<string, unknown> };
  await views()[0]?.load?.(page as never, ctx as never);
  expect(page.data.connections).toMatchObject([
    { id: "photos", status: `Unavailable: ${words}`, detail: said },
  ]);
});
