// The server part of the deployments: each has an instance of its own, which keeps its releases, the
// files of each and its scripts as they were built.

import {
  changed,
  defineServer,
  fromBase64,
  type ServerContext,
  toBase64,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import type { ScriptsBundle } from "@statewalker/fragment.scripts/api";
import { type FilesApi, readFile, readText, writeText } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import { DeploymentImported, type Release, type Visitors } from "./api.js";

/** A deployment's public address: its name ("" before it has one), who may open it there, and the
 * secret of its link ("" before there is one). */
export interface Opened {
  address: string;
  visitors: Visitors;
  key: string;
}

const state = {
  /** The project it is deployed from. */
  project: s.string({ default: "" }),
  /** The newest first. */
  releases: s.json<Release[]>({ type: "array" }, { default: [] }),
  /** The number of the last release made. */
  last: s.integer({ default: 0 }),
  /** The release in use, as the mount says: an export takes it alone. */
  using: s.string({ default: "" }),
  /** Who may open it without an account, and where. No export has it: what is imported is closed. */
  opened: s.json<Opened>(
    { type: "object" },
    { default: { address: "", visitors: "nobody", key: "" } },
  ),
};
type Ctx = ServerContext<typeof state>;

const filesOf = (ctx: Ctx, release: string) =>
  ctx.files({ backend: "sqlite", root: `releases/${release}` });
const bundlesOf = (ctx: Ctx) => ctx.files({ backend: "sqlite", root: "scripts" });
const bundleAt = (release: string) => `/${release}.json`;

const servers = new WeakMap<FilesApi, FilesRpcServer>();

async function forget(ctx: Ctx, release: string) {
  const files = await filesOf(ctx, release);
  for await (const { path } of files.list("/")) await files.remove(path);
  await (await bundlesOf(ctx)).remove(bundleAt(release));
}

/** What an export takes of a deployment: the release that was in use. */
interface Exported {
  project: string;
  last: number;
  release: Release;
  files: Record<string, string>;
  scripts?: ScriptsBundle;
}

const methods = {
  /** The files of a release, as webrun-files-rpc. */
  rpc: async (ctx: Ctx, release: string, method: keyof FilesRpc, args: unknown[]) => {
    const files = await filesOf(ctx, release);
    const rpc = servers.get(files) ?? newFilesRpcServer({ fs: files });
    servers.set(files, rpc);
    return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
  },
  read: (ctx: Ctx) => ({
    project: ctx.state.get("project"),
    releases: ctx.state.get("releases"),
    opened: ctx.state.get("opened"),
  }),
  open: (ctx: Ctx, opened: Opened) => ctx.state.put("opened", opened),
  /** For a visitor: who may come, and the first file of a release that is at one of `paths`. */
  visited: async (ctx: Ctx, release: string, paths: string[]) => {
    const files = await filesOf(ctx, release);
    const opened = ctx.state.get("opened");
    for (const path of paths) {
      const its = await files.stats(`/${path}`);
      if (its?.kind === "file") return { opened, file: { path, size: its.size ?? 0 } };
    }
    return { opened };
  },
  /** The number of the next release: what one that did not end left is forgotten. */
  next: async (ctx: Ctx): Promise<string> => {
    const id = String(ctx.state.get("last") + 1);
    ctx.state.put("last", Number(id));
    await forget(ctx, id);
    return id;
  },
  add: async (ctx: Ctx, project: string, release: Release, scripts?: ScriptsBundle) => {
    if (scripts)
      await writeText(await bundlesOf(ctx), bundleAt(release.id), JSON.stringify(scripts));
    ctx.state.put("project", project);
    ctx.state.put("releases", [release, ...ctx.state.get("releases")]);
  },
  scripts: async (ctx: Ctx, release: string): Promise<ScriptsBundle | null> => {
    const files = await bundlesOf(ctx);
    if (!(await files.exists(bundleAt(release)))) return null;
    return JSON.parse(await readText(files, bundleAt(release)));
  },
  /** Forgets releases. */
  drop: async (ctx: Ctx, ids: string[]) => {
    ctx.state.put(
      "releases",
      ctx.state.get("releases").filter(({ id }) => !ids.includes(id)),
    );
    for (const id of ids) await forget(ctx, id);
  },
  /** `release` is in use now. */
  using: (ctx: Ctx, release: string) => ctx.state.put("using", release),
  /** The main instance's: erases a deployment. */
  erase: async (ctx: Ctx, key: string) => {
    await ctx.instances.delete(key);
  },

  export: async (ctx: Ctx): Promise<Exported | null> => {
    const using = ctx.state.get("using");
    const release = ctx.state.get("releases").find((r) => r.id === using);
    if (!release) return null;
    const from = await filesOf(ctx, release.id);
    const files: Record<string, string> = {};
    for await (const { path, kind } of from.list("/", { recursive: true }))
      if (kind === "file") files[path] = toBase64(await readFile(from, path));
    const scripts = await methods.scripts(ctx, release.id);
    const { project, last } = { project: ctx.state.get("project"), last: ctx.state.get("last") };
    return { project, last, release, files, ...(scripts && { scripts }) };
  },
  import: async (ctx: Ctx, data: Exported | null): Promise<void> => {
    if (!data) return;
    const to = await filesOf(ctx, data.release.id);
    for (const [path, base64] of Object.entries(data.files))
      await to.write(path, [fromBase64(base64)]);
    await methods.add(ctx, data.project, data.release, data.scripts);
    ctx.state.put("last", data.last);
    ctx.state.put("using", data.release.id);
    // the runtime that asks for this was assembled before
    ctx.emit(changed(DeploymentImported, { deployment: ctx.key ?? "" }));
  },
};

export const server = defineServer(methods, { state });
