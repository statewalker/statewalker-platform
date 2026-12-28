// A folder of Google Drive mounted by its form's values: checked before anything is stored, its
// credentials in the vault alone, its files listed and read, and why it does not open. Google is
// played by `fetch`; @statewalker/webrun-files-gdrive's own tests cover the rest of its API.

import { ListFiles, MountStorage, ReadFile } from "@statewalker/system.files/api";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { folderIdOf, storageType } from "../src/storage-type.js";
import { type Json, runtime } from "./app.js";

const SECRET = JSON.stringify({
  type: "authorized_user",
  client_id: "client",
  client_secret: "client-secret",
  refresh_token: "refresh",
});
const FILE = {
  id: "file1",
  name: "plan.md",
  mimeType: "text/markdown",
  size: "8",
  modifiedTime: "2026-12-28T10:00:00.000Z",
  parents: ["folder1"],
};

let requests: Request[] = [];
/** Answers Drive's requests, when set; `tokens` those for an access token. */
let refusal: (() => Response) | undefined;
let tokens: () => Response;

const refuse = (status: number, reason: string) => {
  refusal = () =>
    Response.json({ error: { code: status, message: "No.", errors: [{ reason }] } }, { status });
};

async function google(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  requests.push(request);
  const url = new URL(request.url);
  if (url.hostname === "oauth2.googleapis.com") return tokens();
  if (refusal) return refusal();
  if (url.searchParams.get("alt") === "media") return new Response("the plan");
  if (url.pathname.endsWith("/files")) return Response.json({ files: [FILE] });
  return Response.json({
    id: url.pathname.split("/").at(-1),
    name: "Team",
    mimeType: "application/vnd.google-apps.folder",
  });
}

beforeEach(() => {
  requests = [];
  refusal = undefined;
  tokens = () => Response.json({ access_token: "access", expires_in: 3600 });
  vi.stubGlobal("fetch", google);
});
afterEach(() => vi.unstubAllGlobals());

const values = { folder: "https://drive.google.com/drive/folders/folder1", secret: SECRET };

test("a folder is mounted by its address, and its files read", async () => {
  const { run, stored } = await runtime();
  const m = await run(MountStorage, { type: "gdrive", title: "Team", values });
  expect(m).toMatchObject({ type: "gdrive", mountPoint: "team", status: { ok: true } });
  expect((await run(ListFiles, { uri: m.uri })).entries.map((e: Json) => e.name)).toEqual([
    "plan.md",
  ]);
  expect((await run(ReadFile, { uri: `${m.uri}/plan.md` })).text).toBe("the plan");
  expect(
    requests.some((r) => new URL(r.url).searchParams.get("q")?.includes("'folder1' in parents")),
  ).toBe(true);
  // the credentials are in the vault alone
  expect(JSON.stringify(m) + (await stored())).not.toContain("client-secret");
  expect(await stored()).toContain("vault:");
});

test.each([
  ["folder", { folder: "https://example.com/folders/folder1" }],
  ["secret", { secret: "hunter2" }],
  ["secret", { secret: JSON.stringify({ type: "external_account" }) }],
])("a wrong %s is refused before anything is stored: %j", async (_, wrong) => {
  const { run, stored } = await runtime();
  await expect(
    run(MountStorage, { type: "gdrive", values: { ...values, ...wrong } }),
  ).rejects.toMatchObject({ code: "bad-parameter" });
  expect(requests).toEqual([]);
  expect(await stored()).not.toContain("google-drive");
});

test.each([
  [404, "notFound", /no such folder for these credentials/],
  [403, "accessNotConfigured", /Google Drive API is off/],
  [403, "insufficientFilePermissions", /may not use this folder/],
])("%i %s is said with what to change", async (status, reason, words) => {
  const { run } = await runtime();
  refuse(status, reason);
  const m = await run(MountStorage, { type: "gdrive", values });
  expect(m.status).toEqual({ ok: false, error: expect.stringMatching(words) });
});

test("credentials Google refuses are told apart", async () => {
  const { run } = await runtime();
  tokens = () => Response.json({ error: "invalid_grant" }, { status: 400 });
  const m = await run(MountStorage, { type: "gdrive", values });
  expect(m.status).toEqual({
    ok: false,
    error: "Google refused the credentials: they are wrong, were withdrawn or have expired.",
  });
});

test.each([
  ["", ""],
  ["  1aB-_c ", "1aB-_c"],
  ["https://drive.google.com/drive/my-drive", ""],
  ["https://drive.google.com/drive/folders/1aB-_c?usp=sharing", "1aB-_c"],
  ["https://drive.google.com/drive/u/0/folders/1aB-_c", "1aB-_c"],
  ["https://drive.google.com/open?id=1aB-_c&usp=x", "1aB-_c"],
  ["https://docs.google.com/document/d/1aB", undefined],
  ["a folder", undefined],
])("the folder of %j is %j", (text, id) => {
  expect(folderIdOf(text)).toBe(id);
});

test("what the form shows again is what was stored", () => {
  const spec = storageType.toSpec(values, { name: "m" });
  expect(storageType.fromSpec(spec)).toEqual({ folder: "folder1", secret: SECRET });
  expect(storageType.describe(spec)).toBe("google drive: folder1");
  expect(storageType.describe(storageType.toSpec({ secret: SECRET }, { name: "m" }))).toBe(
    "google drive: /",
  );
});
