// Files an application ships for a fragment's server half (statewalker/statewalker-root#1088): the
// server methods of a fragment that declares `bindings: { shipped: true }` read its own, whole or
// in part; another fragment's are never given, nor any to one that does not declare them.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Application,
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  shippedFiles,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { afterAll, beforeAll, expect, test } from "vitest";
import { localHost } from "../src/index.js";

/** Every `ctx.shipped` a server method was given. */
const given = new Set<unknown>();
const server = defineServer({
  read: async (ctx, file: string, offset?: number, length?: number) => {
    if (!ctx.shipped) return "none";
    given.add(ctx.shipped);
    const bytes = await ctx.shipped.read(
      file,
      offset === undefined ? undefined : { offset, length: length ?? 0 },
    );
    return bytes ? new TextDecoder().decode(bytes) : "missing";
  },
});
type ReadArgs = { file: string; offset?: number; length?: number };
const Read = (id: string) =>
  commandToken(`${id}/read`, {
    title: "Read",
    input: s.json<ReadArgs>({ type: "object" }),
    output: s.json<string>({}),
  });
const Server = (id: string) => adapterToken<Remote<typeof server>>(`${id}/server`);
const reading = (id: string, declares: boolean) =>
  defineFragment({
    id,
    ...(declares ? { bindings: { shipped: true as const } } : {}),
    server,
    contributes: [
      adapter<Remote<typeof server>, typeof server>(Server(id), (f) => f.server),
      command(Read(id), async (ctx, { file, offset, length }) =>
        ctx.get(Server(id)).read(file, offset, length),
      ),
    ],
  });
const reads = reading("org.example.reads", true);
const silent = reading("org.example.silent", false);
const app: Application = {
  id: "org.example.shipped",
  version: "1.0.0",
  fragments: [reads.id, silent.id],
};

let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "shipped-"));
  for (const id of [reads.id, silent.id]) {
    mkdirSync(join(folder, id, "table"), { recursive: true });
    writeFileSync(join(folder, id, "table", "0.bin"), `0123456789 of ${id}`);
  }
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function read(shipped: string | undefined, id: string, args: ReadArgs) {
  const h = localHost(newCatalog([app], [reads, silent]), shipped ? { shipped } : {});
  await h.api("runtime", "alice/s", "create", {
    id: "alice/s",
    owner: "alice",
    application: app.id,
  });
  return h.api("runtime", "alice/s", "run", Read(id).id, args);
}

test("a fragment that declares them reads its shipped files, whole or in part", async () => {
  expect(await read(folder, reads.id, { file: "table/0.bin" })).toBe(`0123456789 of ${reads.id}`);
  expect(await read(folder, reads.id, { file: "table/0.bin", offset: 3, length: 4 })).toBe("3456");
  expect(await read(folder, reads.id, { file: "table/1.bin" })).toBe("missing");
});

test("they are one object on every call of every instance, which a cache can be keyed by", async () => {
  const h = localHost(newCatalog([app], [reads, silent]), { shipped: folder });
  given.clear();
  for (const name of ["alice/one", "bob/two"]) {
    const [owner] = name.split("/");
    await h.api("runtime", name, "create", { id: name, owner, application: app.id });
    for (let i = 0; i < 2; i++)
      await h.api("runtime", name, "run", Read(reads.id).id, { file: "table/0.bin" });
  }
  expect(given.size).toBe(1);
});

test("a path that leaves the fragment's folder is refused", async () => {
  for (const file of [`../${silent.id}/table/0.bin`, "/table/0.bin", "table/../../x", "%2e%2e/x"])
    await expect(read(folder, reads.id, { file })).rejects.toThrow();
});

test("a fragment that does not declare them, or a host with none, has no shipped files", async () => {
  expect(await read(folder, silent.id, { file: "table/0.bin" })).toBe("none");
  expect(await read(undefined, reads.id, { file: "table/0.bin" })).toBe("none");
});

test("a host that ignores ranges answers the part all the same", async () => {
  const whole = { fetch: async () => new Response("0123456789") };
  const bytes = await shippedFiles(whole, "org.example.reads").read("a.bin", {
    offset: 2,
    length: 3,
  });
  expect(new TextDecoder().decode(bytes)).toBe("234");
});
