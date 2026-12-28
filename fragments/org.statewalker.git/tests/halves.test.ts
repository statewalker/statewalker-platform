// The two halves (statewalker/statewalker-root#1119): the runtime half holds no webrun-vcs, only
// the way to the server part, which it lends the project's files, and the mesh, for one operation.

import { AuthError } from "@statewalker/core.sdk/access";
import type { FilesApi } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import { GetStatus } from "../src/api.js";
import { type Lent, MESH_ORIGIN, PART } from "../src/halves.js";
import { listedOnce } from "../src/listing.js";
import { lendMesh } from "../src/mesh.js";
import type { GitProject } from "../src/project.js";
import { answerLent, perform } from "../src/repositories.js";
import { server } from "../src/server.js";
import { fetchThrough } from "../src/transports.js";

const enc = new TextEncoder();
const write = (files: FilesApi, path: string, text: string) =>
  files.write(path, [enc.encode(text)]);

test("the runtime half imports none of webrun-vcs' packages: the server part does", async () => {
  const importsOf = async (entry: string) => {
    const bundle = await rolldown({
      input: new URL(`../src/${entry}`, import.meta.url).pathname,
      external: /^[^./]/,
    });
    const { output } = await bundle.generate({ format: "esm" });
    await bundle.close();
    return output.flatMap((o) => (o.type === "chunk" ? [...o.imports, ...o.dynamicImports] : []));
  };
  const vcs = (name: string) => name.startsWith("@statewalker/vcs-");
  expect((await importsOf("index.ts")).filter(vcs)).toEqual([]);
  expect((await importsOf("server.ts")).filter(vcs)).not.toEqual([]);
});

/** A project of `files`, its two halves joined as a host joins them: what goes between them is
 * cloned, an error by its message only. */
function projectOn(files: FilesApi) {
  const changed: string[] = [];
  const lent: Lent[] = [];
  const cloned = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return structuredClone(await work);
    } catch (e) {
      throw new Error((e as Error).message);
    }
  };
  const context = {
    ask: (op: string, args: unknown[]) => cloned(answerLent(op, structuredClone(args))),
  } as unknown as Parameters<typeof server.run>[0];
  const workspace = {
    requireFor: () => ({
      run: (operation: string, loan: Lent, input: object) => {
        lent.push(loan);
        return cloned(server.run(context, operation, loan, structuredClone(input)));
      },
    }),
    changed: (uri: string) => changed.push(uri),
  };
  const project = { name: "p", root: "resource://p", files, workspace } as unknown as GitProject;
  return { project, changed, lent };
}

test("the files are lent for one operation, no longer", async () => {
  const { project, lent } = projectOn(new MemFilesApi());
  expect(await perform(project, "init", {})).toEqual({ created: true });
  expect(await perform(project, "init", {})).toEqual({ created: false });
  expect(lent[0]?.token).not.toBe(lent[1]?.token);
  await expect(answerLent("files", [lent[0]?.token, "exists", ["/.git/HEAD"]])).rejects.toThrow(
    "Nothing is lent",
  );
});

test("a failure keeps its kind from one half to the other", async () => {
  const files = new MemFilesApi();
  const { project } = projectOn(files);
  await expect(perform(project, "status", {})).rejects.toMatchObject({
    command: GetStatus.id,
    code: "not-a-repository",
    data: { project: "p" },
  });
  await perform(project, "init", {});
  // the remotes' own refusal, in the server part
  const refused = perform(project, "addRemote", { name: "origin", url: "file:///etc" });
  await expect(refused).rejects.toBeInstanceOf(AuthError);
  await expect(refused).rejects.toMatchObject({ status: 403 });
  // the storage's, in this half
  await write(files, "/a.md", "a\n");
  files.write = async () => {
    throw new AuthError(403, "The storage is read-only");
  };
  const commit = { message: "m", paths: [], name: "a", email: "a@x" };
  const readOnly = perform(project, "commit", commit);
  await expect(readOnly).rejects.toBeInstanceOf(AuthError);
  await expect(readOnly).rejects.toMatchObject({
    status: 403,
    message: "The storage is read-only",
  });
  // an unknown operation, or one of every object's own names, is none
  for (const name of ["nothing", "constructor", "toString"])
    await expect(perform(project, name as "status", {})).rejects.toThrow("No such operation");
});

/** `files`, counting the calls it gets by their names. */
function counting(files: FilesApi) {
  const calls: Record<string, number> = {};
  const counted = new Proxy(files, {
    get(target, name) {
      const its = Reflect.get(target, name);
      if (typeof its !== "function") return its;
      return (...args: unknown[]) => {
        calls[String(name)] = (calls[String(name)] ?? 0) + 1;
        return its.apply(target, args);
      };
    },
  });
  return { calls, counted };
}

const namesOf = async (files: FilesApi, path: string) => {
  const names: string[] = [];
  for await (const e of files.list(path)) names.push(`${e.kind === "file" ? "" : "/"}${e.name}`);
  return names.sort();
};

test("a folder is listed once, and again where it was written", async () => {
  const mem = new MemFilesApi();
  for (const path of ["/a.md", "/docs/b.md", "/docs/deep/c.md"]) await write(mem, path, path);
  const { calls, counted } = counting(mem);
  const files = listedOnce(counted);
  for (let i = 0; i < 2; i++) {
    expect(await namesOf(files, "/")).toEqual(["/docs", "a.md"]);
    expect(await namesOf(files, "/docs")).toEqual(["/deep", "b.md"]);
    expect(await files.stats("/docs/b.md")).toEqual(await mem.stats("/docs/b.md"));
    expect(await files.stats("/docs/none.md")).toBeUndefined();
    expect(await files.exists("/a.md")).toBe(true);
  }
  expect(calls).toEqual({ list: 2 });

  await write(files, "/docs/new.md", "new");
  expect(await files.exists("/docs/new.md")).toBe(true);
  expect(await namesOf(files, "/docs")).toEqual(["/deep", "b.md", "new.md"]);
  await namesOf(files, "/docs/deep");
  await files.remove("/docs");
  expect(await files.exists("/docs/deep/c.md")).toBe(false);
  expect(await namesOf(files, "/")).toEqual(["a.md"]);
  await write(files, "/docs", "a file now");
  expect((await files.stats("/docs"))?.kind).toBe("file");
});

test("status and diff list no ignored folder, nor the whole project at once", async () => {
  const mem = new MemFilesApi();
  await write(mem, "/.gitignore", "node_modules/\n");
  await write(mem, "/a.md", "a");
  await write(mem, "/node_modules/lib/index.js", "");
  const listed: { path: string; options?: object }[] = [];
  const { list } = mem;
  mem.list = (path, options) => {
    listed.push({ path, ...(options ? { options } : {}) });
    return list.call(mem, path, options);
  };
  const { project } = projectOn(mem);
  await perform(project, "init", {});
  const commit = { message: "m", paths: [], name: "a", email: "a@x" };
  await perform(project, "commit", commit);
  await write(mem, "/a.md", "b");
  // (webrun-vcs' `add` looks into it)
  listed.length = 0;
  await perform(project, "status", {});
  await perform(project, "diff", {});
  expect(listed.length).toBeGreaterThan(0);
  expect(listed.filter((l) => l.path.includes("node_modules"))).toEqual([]);
  expect(listed.filter((l) => (l.options as { recursive?: boolean })?.recursive)).toEqual([]);
});

test("a request to a peer, and its answer, go between the halves in parts", async () => {
  const large = new Uint8Array(2 * PART + 5).map((_, i) => i % 251);
  let asked: { url: string; body: Uint8Array; header: string | null } | undefined;
  const peers = lendMesh({
    peerUrl: (peer) => `https://mesh.test/${peer}/`,
    async fetch(request) {
      const body = new Uint8Array(await request.arrayBuffer());
      asked = { url: request.url, body, header: request.headers.get("x-git") };
      return new Response(large, { status: 201, headers: { "x-peer": "yes" } });
    },
  });
  const sizes: number[] = [];
  const ask = async (op: string, ...args: unknown[]) => {
    const answer = await peers.answer(op, structuredClone(args));
    for (const its of [...args, answer]) if (its instanceof Uint8Array) sizes.push(its.length);
    return answer;
  };
  const response = await fetchThrough(
    ask,
    new Request(`${MESH_ORIGIN}/bob/repo/git-upload-pack?x=1`, {
      method: "POST",
      headers: { "x-git": "1" },
      body: large,
    }),
  );
  expect(response.status).toBe(201);
  expect(response.headers.get("x-peer")).toBe("yes");
  const got = new Uint8Array(await response.arrayBuffer());
  expect(Buffer.compare(got, large)).toBe(0);
  expect(asked).toMatchObject({
    url: "https://mesh.test/bob/repo/git-upload-pack?x=1",
    header: "1",
  });
  expect(Buffer.compare(asked?.body ?? new Uint8Array(), large)).toBe(0);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(PART);
  // only a peer of the mesh
  await expect(fetchThrough(ask, new Request("https://elsewhere.test/bob/repo"))).rejects.toThrow(
    "Not a peer's URL",
  );
});
