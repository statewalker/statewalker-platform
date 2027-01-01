// The one tree of the workspace's files (statewalker/statewalker-root#1135): its top holds the
// mounts at their mount points, and every folder below holds what its storage lists and the mounts
// inside it. A mount hides a folder of the same path, as its files are what the path answers; a
// folder that only leads to a mount ("cloud" of a mount at cloud/team) is `virtual`: it opens, and
// a storage can be mounted in it, and nothing else. The explorers and the file panels show this
// tree. A folder is named by its URI, the top by "".

import type { Ctx, Mount, Workspace } from "@statewalker/core.sdk";
import {
  type FilesSpec,
  ProjectFiles,
  type StorageType,
  StorageTypes,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import type { Listings } from "./listings.js";
import { childUri, kindOf, locate, nameOf, within } from "./paths.js";

/** The top of the tree. */
export const TOP = "";
const SCHEME = "resource://";

const pathOf = (uri: string) => uri.replace(SCHEME, "").replace(/^\/+|\/+$/g, "");
const uriOf = (path: string) => (path ? `${SCHEME}${path}` : TOP);

/** The folder that holds `uri`, the top for what is in it. */
export const above = (uri: string) => uriOf(pathOf(uri).split("/").slice(0, -1).join("/"));

/** Whether `uri` is `folder` or somewhere inside it. */
export const holds = (folder: string, uri: string) => folder === TOP || within(uri, folder);

/** The folders from `top` (left out) down to `uri` (included). */
export function pathTo(top: string, uri: string): string[] {
  const out: string[] = [];
  for (let at = uri; at !== top && at !== TOP; at = above(at)) out.unshift(at);
  return out;
}

export type EntryKind = "mount" | "directory" | "virtual" | "file";
export const isFolder = (kind: string | undefined) =>
  !!kind && !["file", "error", "loading"].includes(kind);

export interface Entry {
  uri: string;
  name: string;
  kind: EntryKind;
  /** The mount whose root it is. */
  mount?: Mount;
  size?: number;
  lastModified?: number;
}

export interface Listing {
  entries: Entry[];
  /** Its storage has not answered yet. */
  loading?: boolean;
  /** Why the folder's storage did not list it: the mounts inside it are shown all the same. */
  error?: { message: string; mount: Mount };
}

const mountAt = (workspace: Workspace, uri: string) =>
  workspace.mounts().find((m) => m.root === uri);

/** The mounts, each that shows other folders (a version of one) after the first of them. */
function inOrder(workspace: Workspace): Mount[] {
  const out = workspace.storages();
  for (const mount of workspace.mounts()) {
    const [folder] = mount.shows?.folders ?? [];
    if (!mount.shows) continue;
    const last = out.findLastIndex((m) => m.root === folder || m.shows?.folders[0] === folder);
    out.splice(last < 0 ? out.length : last + 1, 0, mount);
  }
  return out;
}

/** The entries of `folder` that lead to mounts, in the mounts' order. */
function mounted(workspace: Workspace, folder: string): Entry[] {
  const depth = folder === TOP ? 0 : pathOf(folder).split("/").length;
  const out = new Map<string, Entry>();
  for (const m of inOrder(workspace)) {
    if (m.root === folder || !holds(folder, m.root)) continue;
    const segments = pathOf(m.root).split("/");
    const uri = uriOf(segments.slice(0, depth + 1).join("/"));
    if (uri === m.root) out.set(uri, { uri, name: m.title, kind: "mount", mount: m });
    else if (!out.has(uri)) out.set(uri, { uri, name: segments[depth] as string, kind: "virtual" });
  }
  return [...out.values()];
}

/** The entries of the tree's top. */
export const topOf = (workspace: Workspace) => mounted(workspace, TOP);

/** What `uri` is in the tree; undefined when nothing is there. */
export async function kindAt(workspace: Workspace, uri: string): Promise<EntryKind | undefined> {
  if (uri === TOP) return "virtual";
  if (mountAt(workspace, uri)) return "mount";
  let at: ReturnType<typeof locate> | undefined;
  try {
    at = locate(workspace, uri);
  } catch {
    // in no mount: at most a folder that leads to one
  }
  return (
    (at && (await kindOf(at).catch(() => undefined))) ??
    (mounted(workspace, uri).length ? "virtual" : undefined)
  );
}

/** `uri`, or the nearest folder above it that is still there. */
export async function nearest(workspace: Workspace, uri: string): Promise<string> {
  let at = uri;
  while (!isFolder(await kindAt(workspace, at))) at = above(at);
  return at;
}

/** What is in `folder`: its storage's entries and the mounts inside it, not sorted (the top is in
 * the mounts' order). `stored` answers what the storages list;
 * with `whole` a slow one is waited for. */
export async function listTree(
  workspace: Workspace,
  folder: string,
  stored: Listings,
  whole = false,
): Promise<Listing> {
  const inner = mounted(workspace, folder);
  const own = new Set(inner.filter((e) => e.kind === "mount").map((e) => e.uri));
  let at: ReturnType<typeof locate>;
  try {
    at = locate(workspace, folder);
  } catch {
    return { entries: inner };
  }
  const entries = new Map<string, Entry>();
  let loading: boolean | undefined;
  try {
    const listed = await stored.of(at, whole);
    loading = listed.loading;
    for (const e of listed.entries) {
      const uri = childUri(folder, e.name);
      if (own.has(uri)) continue;
      entries.set(uri, {
        uri,
        name: e.name,
        kind: e.kind,
        ...(e.kind === "file" ? { size: e.size, lastModified: e.lastModified } : {}),
      });
    }
  } catch (e) {
    // a folder that only leads to a mount is not in the storage around it
    if ((await kindAt(workspace, folder)) !== "virtual")
      return {
        entries: inner,
        error: { message: String((e as Error)?.message ?? e), mount: at.resource.mount },
      };
  }
  // a folder of the storage that also leads to a mount stays the storage's own
  for (const e of inner) if (!entries.has(e.uri)) entries.set(e.uri, e);
  return { entries: [...entries.values()], ...(loading ? { loading } : {}) };
}

/** What a folder is called where there is room for one name: a mount's title, else its last
 * segment. */
export const titleOf = (workspace: Workspace, uri: string) =>
  mountAt(workspace, uri)?.title ?? nameOf(uri);

/** What its kind says of a storage; nothing of one it cannot read (a spec that misses a part), so
 * that one mount never keeps the others from the tree. */
function described(kind: StorageType | undefined, spec: FilesSpec): string | undefined {
  try {
    return kind?.describe(spec);
  } catch {
    return undefined;
  }
}

/** A mount's spec and its kind of storage (undefined when none known here opens it), with the
 * fragment that contributes the kind. */
function kindOfMount(workspace: Workspace, mount: Mount) {
  const spec: FilesSpec = mount.require(ProjectFiles).spec;
  const kinds = workspace.registry.match(workspace, StorageTypes.id).flatMap((p) => {
    const kind = p.create(workspace) as StorageType | undefined;
    return kind?.backend === spec.backend ? [{ kind, source: p.source }] : [];
  });
  return { spec, ...(kinds.find((k) => k.kind.id === spec.type) ?? kinds[0]) };
}

/** How a mount's storage looks: its kind's icon and what the kind says of it ("s3: photos"). A
 * storage of no kind known here is named by its backend. A kind whose storages are all called the same
 * ("database") has that in other languages, as `storages.<id>.name`. */
export async function storageOf(ctx: Ctx, mount: Mount): Promise<{ icon: string; text: string }> {
  const { spec, kind, source } = kindOfMount(ctx.workspace, mount);
  const text = described(kind, spec) ?? `${spec.backend}${spec.root ? `: ${spec.root}` : ""}`;
  return {
    icon: kind?.icon ?? "folder",
    text:
      kind && source
        ? (await ctx.get(L10n).translator(source))(`storages.${kind.id}.name`, text)
        : text,
  };
}

/** Why `mount`'s storage failed, in the words its kind has for it (what to change), else as it
 * came. */
export async function explained(ctx: Ctx, mount: Mount, message: string): Promise<string> {
  try {
    const { spec, kind, source } = kindOfMount(ctx.workspace, mount);
    if (!kind?.explain || !source) return message;
    const say = await ctx.get(L10n).translator(source);
    const texts = {
      t: async (key: string, english: string, params?: Record<string, unknown>) =>
        say(key, english, params),
    };
    return await kind.explain(texts, spec, message);
  } catch {
    return message;
  }
}

/** Lists the root of `mount` once; fails when it takes longer than `limit`. */
async function asked(mount: Mount, limit: number): Promise<void> {
  const list = async () => {
    for await (const _ of mount.require(ProjectFiles).files.list("/")) break;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    const seconds = Math.round(limit / 1000);
    timer = setTimeout(() => fail(new Error(`TimeoutError: no answer in ${seconds} s`)), limit);
  });
  try {
    await Promise.race([list(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Why each mount whose storage does not answer now does not, by its root: each is listed once. One
 * that hangs is given up after `limit` ms, so that it does not keep the others' answers back. */
export async function silent(ctx: Ctx, limit = 10_000): Promise<Record<string, string>> {
  const found = await Promise.all(
    ctx.workspace.mounts().map(async (mount) => {
      try {
        await asked(mount, limit);
        return [];
      } catch (e) {
        return [[mount.root, await explained(ctx, mount, String((e as Error)?.message ?? e))]];
      }
    }),
  );
  return Object.fromEntries(found.flat());
}
