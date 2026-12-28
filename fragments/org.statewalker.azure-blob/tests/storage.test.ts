// A container of Azure Blob Storage mounted by its form's values: checked before anything is
// stored, its secret in the vault alone, its files read and written, and why it does not open.
// The service is played by `fetch`; @statewalker/webrun-files-azure's own tests run on Azurite.

import {
  ConfigureMount,
  ListFiles,
  MountStorage,
  ReadFile,
  WriteFile,
} from "@statewalker/system.files/api";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { credentialsOf, isSecret } from "../src/secret.js";
import { storageType } from "../src/storage-type.js";
import { type Json, runtime } from "./app.js";

const KEY = Buffer.alloc(64, 7).toString("base64");
const SAS = "sv=2024-08-04&ss=b&srt=co&sp=rwdlac&sig=c2lnbmF0dXJl";

/** The container's blobs, and every request made to it. */
const blobs = new Map<string, Uint8Array>();
let requests: Request[] = [];
/** Answers every request, when set. */
let refusal: (() => Response) | undefined;

const refuse = (status: number, code: string) => {
  refusal = () =>
    new Response(`<Error><Code>${code}</Code><Message>No.</Message></Error>`, {
      status,
      headers: { "x-ms-error-code": code },
    });
};

async function service(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  requests.push(request);
  if (refusal) return refusal();
  const url = new URL(request.url);
  const name = decodeURIComponent(url.pathname).split("/").slice(2).join("/");
  if (url.searchParams.get("comp") === "list") {
    const prefix = url.searchParams.get("prefix") ?? "";
    const found = [...blobs].filter(([n]) => n.startsWith(prefix)).sort();
    return new Response(
      `<EnumerationResults><Blobs>${found
        .map(
          ([n, data]) =>
            `<Blob><Name>${n}</Name><Properties><Last-Modified>Mon, 28 Dec 2026 10:00:00 GMT</Last-Modified><Content-Length>${data.length}</Content-Length></Properties></Blob>`,
        )
        .join("")}</Blobs><NextMarker /></EnumerationResults>`,
    );
  }
  if (request.method === "PUT") {
    blobs.set(name, new Uint8Array(await request.arrayBuffer()));
    return new Response(null, { status: 201 });
  }
  const data = blobs.get(name);
  if (!data)
    return new Response(null, { status: 404, headers: { "x-ms-error-code": "BlobNotFound" } });
  return new Response(request.method === "HEAD" ? null : new Uint8Array(data), {
    headers: {
      "content-length": String(data.length),
      "last-modified": "Mon, 28 Dec 2026 10:00:00 GMT",
    },
  });
}

beforeEach(() => {
  blobs.clear();
  requests = [];
  refusal = undefined;
  vi.stubGlobal("fetch", service);
});
afterEach(() => vi.unstubAllGlobals());

const values = { account: "acme", container: "docs", prefix: "/team/", secret: KEY };

test("a folder of a container is mounted, and its files read and written", async () => {
  const { run, stored } = await runtime();
  blobs.set("team/plan.md", new TextEncoder().encode("the plan"));
  blobs.set("other.md", new Uint8Array(1));
  const m = await run(MountStorage, { type: "azure", title: "Team", values });
  expect(m).toMatchObject({ type: "azure", mountPoint: "team", status: { ok: true } });
  expect((await run(ListFiles, { uri: m.uri })).entries.map((e: Json) => e.name)).toEqual([
    "plan.md",
  ]);
  expect((await run(ReadFile, { uri: `${m.uri}/plan.md` })).text).toBe("the plan");
  await run(WriteFile, { uri: `${m.uri}/new.md`, text: "new" });
  expect([...blobs.keys()]).toContain("team/new.md");
  expect(requests.every((r) => r.url.startsWith("https://acme.blob.core.windows.net/docs"))).toBe(
    true,
  );
  expect(requests[0]?.headers.get("authorization")).toMatch(/^SharedKey acme:/);
  // the key is in the vault alone
  expect(JSON.stringify(m) + (await stored())).not.toContain(KEY);
  expect(await stored()).toContain("vault:");
});

test("a SAS address signs each request; another service's address is kept", async () => {
  const { run } = await runtime();
  const endpoint = "http://127.0.0.1:10000/acme/";
  const m = await run(MountStorage, {
    type: "azure",
    values: { ...values, endpoint, secret: ` https://acme.blob.core.windows.net/docs?${SAS} ` },
  });
  expect(m.status).toEqual({ ok: true });
  expect(requests[0]?.url).toMatch(/^http:\/\/127\.0\.0\.1:10000\/acme\/docs\?/);
  expect(new URL(requests[0]?.url as string).searchParams.get("sig")).toBe("c2lnbmF0dXJl");
});

test("another account needs its secret again", async () => {
  const { run } = await runtime();
  const { name } = await run(MountStorage, { type: "azure", values });
  await expect(run(ConfigureMount, { name, values: { account: "other" } })).rejects.toMatchObject({
    code: "secret-again",
  });
  expect(await run(ConfigureMount, { name, values: { prefix: "x" } })).toMatchObject({
    status: { ok: true },
  });
});

test.each([
  ["account", { account: "Acme Inc" }],
  ["container", { container: "My_Docs" }],
  ["container", { container: "a--b" }],
  ["endpoint", { endpoint: "acme.example" }],
  ["secret", { secret: "hunter2" }],
])("a wrong %s is refused before anything is stored: %j", async (_, wrong) => {
  const { run, stored } = await runtime();
  await expect(
    run(MountStorage, { type: "azure", values: { ...values, ...wrong } }),
  ).rejects.toMatchObject({ code: "bad-parameter" });
  expect(requests).toEqual([]);
  expect(await stored()).not.toContain("azure");
});

test.each([
  [404, "ContainerNotFound", "There is no container “docs” in “acme”."],
  [403, "AuthenticationFailed", /key or SAS token is wrong or has expired/],
  [403, "AuthorizationFailure", /“acme” refuses the request/],
  [403, "AuthorizationPermissionMismatch", /does not allow everything needed/],
  [403, "KeyBasedAuthenticationNotPermitted", /does not accept account keys/],
])("%i %s is said with what to change", async (status, code, words) => {
  const { run } = await runtime();
  refuse(status, code);
  const m = await run(MountStorage, { type: "azure", values });
  expect(m.status).toEqual({
    ok: false,
    error: typeof words === "string" ? words : expect.stringMatching(words),
  });
});

test("an account that does not answer is named", async () => {
  const ctx = {
    t: (_: string, text: string, args: Record<string, string> = {}) =>
      text.replace(/\{(\w+)\}/g, (_all, name) => args[name] ?? ""),
  };
  expect(
    await storageType.explain?.(
      ctx as never,
      { backend: "azure-blob", account: "acme" },
      "fetch failed",
    ),
  ).toMatch(/^No answer from https:\/\/acme\.blob\.core\.windows\.net\./);
});

test("what the form shows again is what was stored", () => {
  const spec = storageType.toSpec({ ...values, endpoint: "https://x.example/" }, { name: "m" });
  expect(storageType.fromSpec(spec)).toEqual({
    ...values,
    prefix: "team",
    endpoint: "https://x.example",
  });
  expect(storageType.describe(spec)).toBe("azure: acme/docs/team");
});

test("a key, a SAS token and a SAS address are told apart", () => {
  expect(credentialsOf(` ${KEY}\n`)).toEqual({ accountKey: KEY });
  for (const text of [SAS, `?${SAS}`, `https://acme.blob.core.windows.net/docs?${SAS}`])
    expect(credentialsOf(text)).toEqual({ sasToken: SAS });
  expect(isSecret("https://acme.blob.core.windows.net/docs")).toBe(false);
});
