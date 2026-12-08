// The S3 fragment's server half (fragments/s3/server/handler.ts) with a fake env: its connections
// are the `S3_CONNECTION_<ID>` bindings and nothing else, each served as a FilesApi over HTTP that
// the client stub reads and writes, against rustfs (skipped without it).
import { readText, writeText } from "@statewalker/webrun-files";
import { newClientStub } from "@statewalker/webrun-files-http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createS3Handler } from "../fragments/s3/server/handler.js";
import {
  connectionIdOf,
  parseSecret,
  secretNameOf,
  secretOf,
} from "../fragments/s3/shared/connection.js";
import {
  emptyBucket,
  freshBucket,
  keysIn,
  objectText,
  S3_ACCESS_KEY,
  S3_ENDPOINT,
  S3_REGION,
  S3_SECRET_KEY,
  s3Available,
} from "./s3-support.js";

describe("connection names", () => {
  it("maps ids to secret names and back", () => {
    expect(secretNameOf("my-bucket-1")).toBe("S3_CONNECTION_MY_BUCKET_1");
    expect(connectionIdOf("S3_CONNECTION_MY_BUCKET_1")).toBe("my-bucket-1");
    expect(connectionIdOf("OTHER_MY")).toBeUndefined();
    expect(() => secretNameOf("Bad_Id")).toThrow();
  });

  it("parses a secret, refusing one without its fields", () => {
    const secret = secretOf(
      {
        id: "a",
        title: "A",
        endpoint: "http://x",
        region: "r",
        bucket: "b",
        pathStyle: true,
        accessKeyId: "k",
      },
      "s",
    );
    expect(parseSecret(JSON.stringify(secret))).toEqual(secret);
    expect(() => parseSecret('{"endpoint":"x"}')).toThrow(/needed/);
    expect(() => parseSecret("not json")).toThrow();
  });
});

describe("the server half without S3", () => {
  const env = {
    S3_CONNECTION_ONE: JSON.stringify({
      endpoint: "http://127.0.0.1:1",
      region: "us-east-1",
      bucket: "b",
      accessKeyId: "k",
      secretAccessKey: "s",
    }),
    S3_CONNECTION_BROKEN: "{not json",
    OTHER_SECRET: "never listed",
    LAUNCH_SECRET: "x",
  };
  const handler = createS3Handler(env);
  const get = (path: string, init?: RequestInit) =>
    handler(new Request(`http://fragment${path}`, init));

  it("lists the connections it has a secret for, and no secret", async () => {
    const response = await get("/connections");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.connections).toEqual([{ id: "broken", error: expect.any(String) }, { id: "one" }]);
    expect(JSON.stringify(body)).not.toContain('"s"');
  });

  it("answers 404 for an unknown connection or path, 409 for an unusable one", async () => {
    expect((await get("/connections/two/?capabilities")).status).toBe(404);
    expect((await get("/elsewhere")).status).toBe(404);
    expect((await get("/connections/broken/?capabilities")).status).toBe(409);
    expect((await get("/connections", { method: "POST" })).status).toBe(405);
  });

  it("reports a connection error in its status", async () => {
    const body = await (await get("/status/one")).json();
    expect(body.ok).toBe(false);
    expect(body.error).toBeTruthy();
  });
});

const available = await s3Available();

describe.skipIf(!available)("the server half against rustfs", () => {
  let bucket: string;
  let handler: (request: Request) => Promise<Response>;
  const secret = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      endpoint: S3_ENDPOINT,
      region: S3_REGION,
      bucket,
      prefix: "root/dir",
      pathStyle: true,
      accessKeyId: S3_ACCESS_KEY,
      secretAccessKey: S3_SECRET_KEY,
      ...overrides,
    });
  beforeAll(async () => {
    bucket = await freshBucket("s3-server");
    handler = createS3Handler({
      [secretNameOf("main")]: secret(),
      [secretNameOf("wrong-key")]: secret({ secretAccessKey: "not-the-key" }),
    });
  });
  afterAll(async () => {
    if (bucket) await emptyBucket(bucket);
  });

  const files = () =>
    newClientStub({
      baseUrl: "http://fragment/connections/main/",
      fetch: handler,
      methods: "post",
    });

  it("serves the bucket under the prefix as a FilesApi", async () => {
    const fs = await files();
    await fs.mkdir("/notes");
    await writeText(fs, "/notes/hello.md", "# Hello");
    expect(await readText(fs, "/notes/hello.md")).toBe("# Hello");
    expect(await objectText(bucket, "root/dir/notes/hello.md")).toBe("# Hello");
    const names: string[] = [];
    for await (const entry of fs.list("/notes")) names.push(entry.name);
    expect(names).toEqual(["hello.md"]);
    expect(await fs.copy("/notes/hello.md", "/notes/copy.md")).toBe(true);
    expect(await fs.move("/notes/copy.md", "/moved.md")).toBe(true);
    expect(await readText(fs, "/moved.md")).toBe("# Hello");
    expect(await fs.remove("/notes")).toBe(true);
    expect(await keysIn(bucket, "root/")).toEqual(["root/dir/moved.md"]);
  });

  it("creates an empty file (S3FilesApi writes nothing for no chunks)", async () => {
    const fs = await files();
    await fs.write("/empty.txt", []);
    expect(await fs.stats("/empty.txt")).toMatchObject({ kind: "file", size: 0 });
    expect(await objectText(bucket, "root/dir/empty.txt")).toBe("");
    expect(await fs.remove("/empty.txt")).toBe(true);
  });

  it("tests a connection with its stored key", async () => {
    expect(await (await handler(new Request("http://fragment/status/main"))).json()).toEqual({
      ok: true,
    });
    const wrong = await (await handler(new Request("http://fragment/status/wrong-key"))).json();
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toMatch(/Signature|Access|denied|403/i);
  });

  it("never takes an endpoint or bucket from the request", async () => {
    const response = await handler(
      new Request("http://fragment/connections/main/?capabilities&endpoint=http://evil&bucket=x"),
    );
    expect(response.status).toBe(200);
    const fs = await files();
    expect(await readText(fs, "/moved.md")).toBe("# Hello");
  });
});
