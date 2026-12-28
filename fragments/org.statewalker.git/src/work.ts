// What the fragment does with a repository, in its server part, which holds webrun-vcs
// (statewalker/statewalker-root#1119): one function per command, over the project's files as the
// runtime half lends them (./repositories.ts). Nothing here knows who asks: the runtime half
// checked what the caller may do, and leaves out of the answer what they may not see. Inputs and
// answers are plain data; `changed` names the project's files an operation wrote.

import { fail } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Git, isPushSuccessful } from "@statewalker/vcs-commands";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type Branches,
  type CommitInfo,
  type FileState,
  Pull,
  Push,
  type Remote,
  type Status,
  type StatusEntry,
} from "./api.js";
import type { Done } from "./halves.js";

/** An open repository, and its project as the caller named it. */
export interface Repo {
  git: Git;
  files: FilesApi;
  project: string;
  /** Gives the runtime half a part of a file's bytes. */
  give(part: Uint8Array): Promise<void>;
}

const STATES: readonly FileState[] = [
  "conflicting",
  "added",
  "changed",
  "removed",
  "modified",
  "missing",
  "untracked",
];

const short = (ref: string | undefined) => ref?.replace(/^refs\/heads\//, "") || undefined;

/** The current branch's short name and HEAD's commit (none before the first commit). */
async function headOf(git: Git): Promise<{ branch?: string; head?: string }> {
  const wc = git.workingCopy;
  const branch = short(await wc.getCurrentBranch());
  const head = await wc.getHead();
  return { ...(branch ? { branch } : {}), ...(head ? { head } : {}) };
}

/** The status, every entry of it. */
export async function statusOf(git: Git): Promise<Status> {
  const s = await git.status().call();
  const seen = new Set<string>();
  const entries: StatusEntry[] = [];
  for (const state of STATES)
    for (const path of (s as unknown as Record<FileState, Set<string>>)[state] ?? []) {
      if (seen.has(path)) continue;
      seen.add(path);
      entries.push({ path, state });
    }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return { ...(await headOf(git)), clean: entries.length === 0, entries };
}

/** Every change staged (`git add -A`), or only `paths`. */
async function stage(git: Git, paths: string[]) {
  const patterns = paths.length ? paths : ["."];
  const add = git.add();
  for (const p of patterns) add.addFilepattern(p);
  await add.call();
  const update = git.add().setUpdate(true);
  for (const p of patterns) update.addFilepattern(p);
  await update.call();
}

export async function logOf(git: Git, max = 50, path?: string): Promise<CommitInfo[]> {
  const commits: CommitInfo[] = [];
  const log = git.log().setMaxCount(Math.max(1, Math.min(Number(max) || 50, 1000)));
  if (path) log.addPath(path);
  try {
    for await (const c of await log.call())
      commits.push({
        id: c.id,
        message: c.message,
        author: c.author.name,
        email: c.author.email,
        at: c.author.timestamp * 1000,
        parents: [...c.parents],
      });
  } catch (e) {
    // no commit yet: an empty history
    if (!(await git.workingCopy.getHead())) return [];
    throw e;
  }
  return commits;
}

/** The paths that differ between two commits. */
export async function changedBetween(git: Git, from?: string, to?: string): Promise<string[]> {
  if (!from || !to || from === to) return [];
  const entries = await git.diff().setOldTree(from).setNewTree(to).call();
  return entries.flatMap((e) =>
    [e.oldPath, e.newPath].filter((p): p is string => !!p && p !== "/dev/null"),
  );
}

// ---- remotes: a remote's URL is checked before any transport: only `http(s)://`, `httpeers://`
// and `httpeers+git://` (never a path or `file://`, which would reach the host's own files, nor
// ssh)

const SCHEMES = /^(https?|httpeers|httpeers\+git):\/\//i;

/** Throws unless `url` is a remote the runtime may reach. */
function assertRemoteUrl(url: string): string {
  if (typeof url !== "string" || !SCHEMES.test(url))
    throw new AuthError(
      403,
      `Not a remote the runtime reaches: ${String(url)} (https://, httpeers://)`,
    );
  return url;
}

async function remotesOf(git: Git): Promise<Remote[]> {
  return (await git.remoteList().call())
    .map((r) => ({ name: r.name, url: r.urls[0] ?? "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The remote's URL(s), each checked: a remote named in `.git/config` may have been written by
 * anyone who writes the project's files. */
async function checkedRemote(git: Git, name: string): Promise<void> {
  const config = (await git.remoteList().call()).find((r) => r.name === name);
  if (!config) fail(Push, "unknown-remote", { remote: name });
  for (const url of [...config.urls, ...config.pushUrls]) assertRemoteUrl(url);
}

async function currentBranch(git: Git, project: string): Promise<string> {
  return (await headOf(git)).branch || fail(Push, "detached", { project });
}

/** A push or a pull: the remote, the branch, and the token to send (never a `vault:` reference:
 * the runtime half gave its secret). */
interface Exchange {
  remote: string;
  branch?: string;
  token?: string;
}

/** The operations, each on an open repository. */
export const operations = {
  status: async ({ git }: Repo, _: Record<string, never>): Promise<Done<Status>> => ({
    value: await statusOf(git),
  }),

  /** The whole text: the runtime half leaves out the files the caller may not see. */
  diff: async ({ git }: Repo, { path, staged }: { path?: string; staged?: boolean }) => {
    const diff = git.diff();
    if (staged) diff.setCached(true);
    if (path) diff.setPathFilter(path);
    return { value: { text: await diff.callText() } };
  },

  commit: async (
    { git }: Repo,
    {
      message,
      paths,
      name,
      email,
    }: Record<"message" | "name" | "email", string> & { paths: string[] },
  ) => {
    await stage(git, paths);
    const c = await git
      .commit()
      .setMessage(message)
      .setAuthor(name, email)
      .setCommitter(name, email)
      .call();
    return { value: { id: c.id } };
  },

  log: async ({ git }: Repo, { max, path }: { max?: number; path?: string }) => ({
    value: { commits: await logOf(git, max, path) },
  }),

  branches: async ({ git }: Repo, _: Record<string, never>): Promise<Done<Branches>> => {
    const branches = (await git.branchList().call()).map((r) => short(r.name) ?? r.name).sort();
    const { branch } = await headOf(git);
    return { value: { ...(branch ? { current: branch } : {}), branches } };
  },

  createBranch: async ({ git }: Repo, { name, from }: { name: string; from?: string }) => {
    const create = git.branchCreate().setName(name);
    if (from) create.setStartPoint(from);
    await create.call();
    return { value: { name } };
  },

  deleteBranch: async ({ git }: Repo, { name, force }: { name: string; force: boolean }) => {
    await git.branchDelete().setBranchNames(name).setForce(force).call();
    return { value: { name } };
  },

  switch: async ({ git }: Repo, { name, create }: { name: string; create: boolean }) => {
    const before = (await headOf(git)).head;
    const checkout = git.checkout().setName(name);
    if (create) checkout.setCreateBranch(true);
    await checkout.call();
    const after = await headOf(git);
    return {
      value: { branch: after.branch ?? name },
      changed: await changedBetween(git, before, after.head),
    };
  },

  restore: async (
    { git }: Repo,
    { paths, source, staged }: { paths: string[]; source?: string; staged: boolean },
  ) => {
    const restore = git.restore();
    for (const p of paths) restore.addPath(p);
    if (source) restore.setSource(source);
    if (staged) restore.setStaged(true).setWorktree(false);
    else restore.setWorktree(true);
    await restore.call();
    return { value: { paths }, ...(staged ? {} : { changed: paths }) };
  },

  /** A file as a commit has it (`HEAD`: the last one): given in parts; whether there is one. */
  file: async ({ git, give }: Repo, { path, version }: { path: string; version: string }) => {
    const { history } = git.workingCopy;
    const commit = version === "HEAD" ? await git.workingCopy.getHead() : version;
    let id = commit && (await history.commits.getTree(commit));
    for (const name of path.split("/")) {
      const entry = id && (await history.trees.getEntry(id, name));
      if (!entry) return { value: false };
      id = entry.id;
    }
    const chunks = id && (await history.blobs.load(id));
    if (!chunks) return { value: false };
    for await (const chunk of chunks) await give(chunk);
    return { value: true };
  },

  remotes: async ({ git }: Repo, _: Record<string, never>) => ({
    value: { remotes: await remotesOf(git) },
  }),

  addRemote: async ({ git }: Repo, { name, url }: Remote) => {
    await git.remoteAdd().setName(name).setUri(assertRemoteUrl(url)).call();
    return { value: { name, url } };
  },

  removeRemote: async ({ git }: Repo, { name }: { name: string }) => {
    await git.remoteRemove().setRemoteName(name).call();
    return { value: { name } };
  },

  push: async ({ git, project }: Repo, its: Exchange & { force: boolean }) => {
    await checkedRemote(git, its.remote);
    const name = its.branch ?? (await currentBranch(git, project));
    const push = git
      .push()
      .setRemote(its.remote)
      .setRefSpecs(`refs/heads/${name}:refs/heads/${name}`);
    if (its.force) push.setForce(true);
    if (its.token) push.setCredentials({ token: its.token });
    const result = await push.call();
    const updates = result.remoteUpdates.map((u) => ({
      ref: u.remoteName,
      status: String(u.status),
    }));
    if (!isPushSuccessful(result))
      fail(Push, "push-refused", {
        updates: updates.map((u) => `${u.ref} ${u.status}`).join(", "),
      });
    return { value: { updates } };
  },

  pull: async ({ git, files, project }: Repo, its: Exchange) => {
    await checkedRemote(git, its.remote);
    const name = its.branch ?? (await currentBranch(git, project));
    const before = await git.workingCopy.getHead();
    // fetch and merge: diverged branches are merged (git's `--no-rebase`), never refused
    const pull = git.pull().setRemote(its.remote).setRemoteBranchName(name).setRebase(false);
    if (its.token) pull.setCredentials({ token: its.token });
    const result = await pull.call();
    const status = String(result.mergeResult?.status ?? result.rebaseResult?.status ?? "");
    if (!result.successful) fail(Pull, "not-merged", { status });
    const head = await git.workingCopy.getHead();
    let changed: string[] = [];
    if (before && head) changed = await changedBetween(git, before, head);
    else if (head)
      // the first pull into a new repository: every file it brought is news
      for await (const e of files.list("/", { recursive: true })) {
        const path = e.path.replace(/^\/+/, "");
        if (e.kind === "file" && path !== ".git" && !path.startsWith(".git/")) changed.push(path);
      }
    return { value: { ...(head ? { head } : {}), status }, changed };
  },
};

/** The operations that read the whole working tree before they write: its files are listed ahead
 * for them. Not a pull: it reads the tree once it fetched, which may take long. */
export const WHOLE_TREE: ReadonlySet<string> = new Set(["status", "diff", "commit", "switch"]);

/** The operation that makes a repository, on the project's files. */
export const making = {
  /** `git init` in the project (or reopening the one there): whether it was created. */
  init: async (files: FilesApi, { branch = "main" }: { branch?: string }) => {
    if (await files.exists("/.git/HEAD")) return { value: { created: false } };
    const { git } = await Git.init()
      .setFilesApi(files)
      .setWorktree(true)
      .setInitialBranch(branch)
      .call();
    await git.close?.();
    return { value: { created: true } };
  },
};
