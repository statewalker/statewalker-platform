// What the fragment does with a repository, in its server part, which holds webrun-vcs
// (statewalker/statewalker-root#1119): one function per command, over the project's files as the
// runtime half lends them (./repositories.ts). Nothing here knows who asks: the runtime half
// checked what the caller may do, and leaves out of the answer what they may not see. Inputs and
// answers are plain data; `changed` names the project's files an operation wrote.

import { fail } from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { TRASH } from "@statewalker/system.files/api";
import {
  ChangeType,
  CheckoutStage,
  CheckoutStatus,
  Git,
  type GitOptions,
  isPushSuccessful,
  ListBranchMode,
  MergeOperation,
  NotMergedError,
  RefNotFoundError,
  RevisionError,
} from "@statewalker/vcs-commands";
import { type FilesApi, tryReadFile } from "@statewalker/webrun-files";
import {
  type Branches,
  Clone,
  type CommitFile,
  type CommitInfo,
  DeleteBranch,
  type FileState,
  Pull,
  Push,
  type Remote,
  type Status,
  type StatusEntry,
} from "./api.js";
import type { Done } from "./halves.js";
import { openRepository } from "./repo.js";
import { sendToken } from "./transports.js";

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

/** git's letter for what a commit did to a file. */
const LETTERS: Record<ChangeType, string> = {
  [ChangeType.ADD]: "A",
  [ChangeType.MODIFY]: "M",
  [ChangeType.DELETE]: "D",
  [ChangeType.RENAME]: "R",
  [ChangeType.COPY]: "C",
};
/** The tree of no files, every repository's: what a first commit is compared with. */
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const short = (ref: string | undefined) => ref?.replace(/^refs\/heads\//, "") || undefined;

/** A remote's branch without the remote's name (origin/main: main). */
const afterRemote = (name: string) => name.slice(name.indexOf("/") + 1);

/** The current branch's short name and HEAD's commit (none before the first commit). */
export async function headOf(git: Git): Promise<{ branch?: string; head?: string }> {
  const wc = git.workingCopy;
  const branch = short(await wc.getCurrentBranch());
  const head = await wc.getHead();
  return { ...(branch ? { branch } : {}), ...(head ? { head } : {}) };
}

/** The branch the current one follows and how far apart they are, from the header lines of `git
 * status --porcelain=v2 --branch`. */
function upstreamOf(text: string): Status["upstream"] {
  const name = /^# branch\.upstream (.+)$/m.exec(text)?.[1];
  if (!name) return undefined;
  const apart = /^# branch\.ab \+(\d+) -(\d+)$/m.exec(text);
  return {
    name,
    ahead: Number(apart?.[1] ?? 0),
    behind: Number(apart?.[2] ?? 0),
    gone: !apart,
  };
}

/** What a merge under way merges, as its message names it; undefined when there is none. */
async function mergingOf(git: Git): Promise<string | undefined> {
  const merge = await git.workingCopy.getMergeState();
  if (!merge) return undefined;
  return (
    /^Merge (?:remote-tracking )?branch '([^']+)'/.exec(merge.message ?? "")?.[1] ??
    merge.mergeHead.slice(0, 7)
  );
}

/** A change a commit may record. */
export interface Change extends Pick<StatusEntry, "path" | "staged" | "unstaged"> {
  /** The name a renamed file had. */
  from?: string;
}

/** Every change, each file of a new folder too. */
async function changesOf(git: Git): Promise<Change[]> {
  const { files } = await git.status().setUntrackedFiles("all").call();
  const changes = new Map<string, Change>();
  // (a path removed from the index and still in the working tree has two lines)
  for (const { path, index, worktree, renamedFrom } of files) {
    const its = changes.get(path) ?? { path };
    if (!" ?!".includes(index)) its.staged = index;
    if (!" !".includes(worktree)) its.unstaged = worktree;
    if (renamedFrom) its.from = renamedFrom;
    if (its.staged || its.unstaged) changes.set(path, its);
  }
  return [...changes.values()].sort((a, b) => a.path.localeCompare(b.path));
}

const INDEX = "/.git/index";

/** Runs `work`, which writes the index: one that fails leaves the index as it was. */
async function keepingIndex<T>(files: FilesApi, work: () => Promise<T>): Promise<T> {
  const before = await tryReadFile(files, INDEX);
  try {
    return await work();
  } catch (e) {
    if (before) await files.write(INDEX, [before]);
    else await files.remove(INDEX);
    throw e;
  }
}

/** The status, every entry of it; `ignored` too: what the ignore rules leave out, a folder as one
 * entry ("node_modules/"), none entered. */
export async function statusOf(git: Git, ignored = false): Promise<Status & { ignored: string[] }> {
  const command = git.status();
  if (ignored) command.setIgnored("matching");
  const { status: s, text } = await command.callText({ format: "porcelain-v2", branch: true });
  const columns = new Map<string, Pick<StatusEntry, "staged" | "unstaged">>();
  // (a path removed from the index and still in the working tree has two lines)
  for (const { path, index, worktree } of s.files) {
    const its = columns.get(path) ?? {};
    if (index !== " " && index !== "?") its.staged = index;
    if (worktree !== " ") its.unstaged = worktree;
    columns.set(path, its);
  }
  const seen = new Set<string>();
  const entries: StatusEntry[] = [];
  for (const state of STATES)
    for (const path of (s as unknown as Record<FileState, Set<string>>)[state] ?? []) {
      if (seen.has(path)) continue;
      seen.add(path);
      entries.push({ path, state, ...columns.get(path) });
    }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  const upstream = upstreamOf(text);
  const at = await headOf(git);
  const named = await mergingOf(git);
  // a pull merges the remote's branch, of the same name
  const merging = named && named === at.branch ? (upstream?.name ?? named) : named;
  return {
    ...at,
    clean: entries.length === 0,
    entries,
    ...(upstream ? { upstream } : {}),
    ...(merging ? { merging } : {}),
    ignored: [...s.ignored],
  };
}

/** Every change staged (`git add -A`), or only `paths`. */
export async function stage(git: Git, paths: string[]) {
  const patterns = paths.length ? paths : ["."];
  const add = async (names: string[]) => {
    const command = git.add();
    for (const p of names) command.addFilepattern(p);
    await command.call();
  };
  try {
    await add(patterns);
  } catch (e) {
    // a tracked file that the ignore rules name since: the update below stages it
    const { tracked, others } = await trackedOf(git, patterns);
    if (!tracked.length) throw e;
    if (others.length) await add(others);
  }
  const update = git.add().setUpdate(true);
  for (const p of patterns) update.addFilepattern(p);
  await update.call();
}

/** Of `paths`, the changed files git has already, and the others. */
async function trackedOf(git: Git, paths: string[]) {
  const { entries } = await statusOf(git);
  const known = new Set(entries.filter((e) => e.state !== "untracked").map((e) => e.path));
  return {
    tracked: paths.filter((p) => known.has(p)),
    others: paths.filter((p) => !known.has(p)),
  };
}

/** The latest commits of HEAD, or, with `range`, those of one commit that another has not. */
export async function logOf(
  git: Git,
  max = 50,
  path?: string,
  range?: { of: string; not?: string },
): Promise<CommitInfo[]> {
  const commits: CommitInfo[] = [];
  const log = git.log().setMaxCount(Math.max(1, Math.min(Number(max) || 50, 1000)));
  if (path) log.addPath(path);
  if (range) log.add(range.of);
  if (range?.not) log.not(range.not);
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

/** Folders that hold no file of the project: the repository, and what was deleted. */
const ASIDE = new Set([".git", TRASH]);

/** The files of a project's folder, `.git` and the trash aside. */
export async function filesOf(files: FilesApi): Promise<string[]> {
  const paths: string[] = [];
  for await (const e of files.list("/", { recursive: true })) {
    const path = e.path.replace(/^\/+/, "");
    if (e.kind === "file" && !ASIDE.has(path.split("/", 1)[0] ?? "")) paths.push(path);
  }
  return paths;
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
async function checkedRemote(git: Git, its: Exchange, push: boolean): Promise<string[]> {
  const { remote, token, to } = its;
  const config = (await git.remoteList().call()).find((r) => r.name === remote);
  // (one that `.git/remotes` alone names has no address here)
  if (!config?.urls.length) return fail(Push, "unknown-remote", { remote });
  const urls = await contactedOf(git, remote, push);
  for (const url of [...config.urls, ...config.pushUrls, ...urls]) assertRemoteUrl(url);
  if (token && urls.join(" ") !== to)
    throw new AuthError(403, `The address of ${remote} changed: nothing was sent`);
  return urls;
}

/** The URLs a push to `remote`, or a fetch from it, contacts: git's own reading of the
 * configuration (`pushurl`, `insteadOf`), which anyone who writes the project's files may have
 * written. An unknown remote's is its name. */
async function contactedOf(git: Git, remote: string, push: boolean): Promise<string[]> {
  if (!(await git.remoteList().call()).find((r) => r.name === remote)?.urls.length) return [remote];
  return git.remoteGetUrl().setRemoteName(remote).setPush(push).setAll(push).call();
}

async function currentBranch(git: Git, project: string): Promise<string> {
  return (await headOf(git)).branch || fail(Push, "detached", { project });
}

/** An entry of a folder of a commit; no `size`: a folder. */
export interface VersionEntry {
  name: string;
  size?: number;
}

/** A repository as the files panels show it. */
export interface Overview {
  status: Status & { ignored: string[] };
  remotes: string[];
  last: CommitInfo | undefined;
}

/** A push or a pull: the remote, the branch, and the token to send (never a `vault:` reference:
 * the runtime half gave its secret). */
interface Exchange {
  remote: string;
  branch?: string;
  token?: string;
  /** The URLs the token is for (`contacted`): it goes nowhere else. */
  to?: string;
}

/** What a remote says to who may not reach it, or not without a token. */
async function signedIn<T>(remote: string, exchange: () => Promise<T>): Promise<T> {
  try {
    return await exchange();
  } catch (e) {
    for (let at: unknown = e; at instanceof Error; at = at.cause)
      if (at.name === "AuthenticationError") fail(Push, "needs-token", { remote });
    throw e;
  }
}

/** Has the current branch follow the remote's of its name, as `git push -u` does, when it follows
 * none and the remote has one: `status` then counts the commits apart. */
async function followRemote(git: Git, remote: string, branch: string): Promise<void> {
  const current = (await headOf(git)).branch;
  if (current !== branch || (await statusOf(git)).upstream) return;
  const known = await git.branchList().setListMode(ListBranchMode.REMOTE).call();
  if (known.some((r) => r.name === `refs/remotes/${remote}/${branch}`))
    await git.branchSetUpstream().setUpstream(`${remote}/${branch}`).call();
}

/** An operation that failed after it wrote: `changed` as `Done`'s. */
export class Wrote extends Error {
  constructor(
    readonly why: unknown,
    readonly changed: string[],
  ) {
    super(String(why));
  }
}

/** Deletes the new files at `paths`, as `git clean -fd`: in a folder what is ignored stays, and a
 * repository of its own is never touched. What went. */
async function cleaned(git: Git, paths: string[]): Promise<string[]> {
  if (!paths.length) return [];
  const { cleaned } = await git
    .clean()
    .setPaths(new Set(paths.map((p) => `:(literal)${p}`)))
    .setCleanDirectories(true)
    .setDryRun(false)
    .call();
  return [...cleaned].map((p) => p.replace(/\/$/, ""));
}

/** The operations, each on an open repository. */
export const operations = {
  status: async ({ git }: Repo, asked: { ignored?: boolean }): Promise<Done<Status>> => {
    const { ignored, ...status } = await statusOf(git, asked.ignored);
    return { value: asked.ignored ? { ...status, ignored } : status };
  },

  /** What a commit would record, and what a merge under way merges. */
  changes: async ({ git }: Repo, _: Record<string, never>) => {
    const merging = await mergingOf(git);
    return { value: { changes: await changesOf(git), ...(merging ? { merging } : {}) } };
  },

  /** The files of a new folder, which the status tells of whole ("src/"). */
  inside: async ({ git }: Repo, { folder }: { folder: string }): Promise<Done<string[]>> => ({
    value: (await changesOf(git)).flatMap((c) =>
      c.unstaged === "?" && c.path !== folder && c.path.startsWith(folder) ? [c.path] : [],
    ),
  }),

  /** What the files panels show of a repository: its status, what it ignores, the names of its
   * remotes and its last commit. */
  overview: async ({ git }: Repo, _: Record<string, never>): Promise<Done<Overview>> => ({
    value: {
      status: await statusOf(git, true),
      remotes: (await remotesOf(git)).map((r) => r.name),
      last: (await logOf(git, 1))[0],
    },
  }),

  /** The whole text: the runtime half leaves out the files the caller may not see. */
  diff: async ({ git }: Repo, { path, staged }: { path?: string; staged?: boolean }) => {
    const diff = git.diff();
    if (staged) diff.setCached(true);
    if (path) diff.setPathFilter(path);
    // whatever the repository's configuration says, in the form `visibleDiff` reads
    diff.setOptions({ defaultPrefix: true, submoduleFormat: "short", color: false });
    return { value: { text: await diff.callText() } };
  },

  /** `only`: the files the commit may record; with another in the index, nothing is recorded and
   * the index stays as it was. */
  commit: async (
    { git, files }: Repo,
    {
      message,
      paths,
      only,
      staged,
      amend,
      name,
      email,
    }: Record<"message" | "name" | "email", string> & {
      paths: string[];
      only?: string[];
      staged?: boolean;
      amend?: boolean;
    },
  ) => {
    if (only)
      await keepingIndex(files, async () => {
        if (!staged) await stage(git, paths);
        const may = new Set(only);
        for (const { path, from, staged: ready } of await changesOf(git))
          if (ready && !(may.has(path) && (!from || may.has(from))))
            throw new Error("it would record a file that its question did not name");
      });
    else if (!staged) await stage(git, paths);
    const commit = git.commit().setMessage(message).setCommitter(name, email);
    // an amended commit keeps its author, as git's
    if (amend) commit.setAmend(true);
    else commit.setAuthor(name, email);
    const c = await commit.call();
    return { value: { id: c.id } };
  },

  stage: async ({ git }: Repo, { paths }: { paths: string[] }) => {
    await stage(git, paths);
    return { value: { paths } };
  },

  unstage: async ({ git }: Repo, { paths }: { paths: string[] }) => {
    const reset = git.reset();
    for (const p of paths.length ? paths : ["."]) reset.addPath(p);
    await reset.call();
    return { value: { paths } };
  },

  discard: async ({ git }: Repo, { paths }: { paths: string[] }) => {
    const { entries } = await statusOf(git);
    const covers = (path: string) =>
      paths.some((p) => {
        const at = p.replace(/\/$/, "");
        return path === p || path.replace(/\/$/, "") === at || path.startsWith(`${at}/`);
      });
    const lost = entries.filter((e) => e.unstaged && e.state !== "conflicting" && covers(e.path));
    // (`?` in a folder git tells of whole: only the file or the folder that was named goes)
    const inNew = paths.filter(
      (p) =>
        !lost.some((e) => e.path.replace(/\/$/, "") === p.replace(/\/$/, "")) &&
        entries.some(
          (e) => e.state === "untracked" && e.path.endsWith("/") && p.startsWith(e.path),
        ),
    );
    const untracked = lost.filter((e) => e.unstaged === "?").map((e) => e.path);
    const tracked = lost.filter((e) => e.unstaged !== "?").map((e) => e.path);
    if (tracked.length) {
      const restore = git.restore().setWorktree(true);
      for (const p of tracked) restore.addPath(p);
      await restore.call();
    }
    const news = [...untracked, ...inNew].map((p) => p.replace(/\/$/, ""));
    const gone = await cleaned(git, news);
    if (news.length && !gone.length && !tracked.length)
      throw new Error(
        `${news.join(", ")}: a repository of its own or ignored files, which discarding leaves; delete the folder instead`,
      );
    return { value: { paths: [...tracked, ...gone] }, changed: [...tracked, ...gone] };
  },

  resolve: async ({ git }: Repo, { paths, side }: { paths: string[]; side: "ours" | "theirs" }) => {
    const { files: lines } = await git.status().call();
    const stages = new Map(lines.flatMap((f) => (f.stages ? [[f.path, f.stages] as const] : [])));
    for (const path of paths) {
      const its = stages.get(path);
      if (!its) throw new Error(`${path} is in no conflict`);
      // a side that deleted the file: resolved by deleting it
      if (its[side === "ours" ? 1 : 2])
        await git
          .restore()
          .addPath(path)
          .setStage(side === "ours" ? CheckoutStage.OURS : CheckoutStage.THEIRS)
          .setWorktree(true)
          .call();
      else await git.rm().addFilepattern(path).setForce(true).setQuiet(true).call();
      if (its[side === "ours" ? 1 : 2]) await stage(git, [path]);
    }
    return { value: { paths }, changed: paths };
  },

  merge: async ({ git }: Repo, { name, by, email }: Record<"name" | "by" | "email", string>) => {
    const before = (await headOf(git)).head;
    const who = {
      name: by,
      email,
      timestamp: Math.floor(Date.now() / 1000),
      tzOffset: "+0000",
    };
    const result = await git.merge().include(name).setAuthor(who).setCommitter(who).call();
    const status = String(result.status);
    const conflicts = result.conflicts ?? [];
    if (status === "failed" || status === "aborted")
      throw new Error(
        result.message ??
          `Not merged: ${[...(result.failingPaths?.keys() ?? [])].join(", ") || status}`,
      );
    const changed = conflicts.length
      ? (await statusOf(git)).entries.map((e) => e.path)
      : await changedBetween(git, before, (await headOf(git)).head);
    return { value: { status, conflicts }, changed };
  },

  abortMerge: async ({ git }: Repo, _: Record<string, never>) => {
    const changed = (await statusOf(git)).entries.map((e) => e.path);
    await git.merge().setOperation(MergeOperation.ABORT).call();
    return { value: {}, changed };
  },

  commitFiles: async ({ git }: Repo, { id }: { id: string }) => {
    const log = git.log().setMaxCount(1).add(id);
    let parent: string | undefined;
    for await (const c of await log.call()) parent = c.parents[0];
    const diff = git.diff().setNewTree(id).setRenames(true);
    const entries = await diff.setOldTree(parent ?? EMPTY_TREE).call();
    const files: CommitFile[] = entries.map((e) => {
      const change = LETTERS[e.changeType];
      const path = change === "D" ? e.oldPath : e.newPath;
      return {
        path: String(path),
        change,
        ...(change === "R" || change === "C" ? { from: String(e.oldPath) } : {}),
      };
    });
    return { value: { files, ...(parent ? { parent } : {}) } };
  },

  log: async (
    { git }: Repo,
    { max, path, incoming }: { max?: number; path?: string; incoming?: boolean },
  ) => {
    if (!incoming) return { value: { commits: await logOf(git, max, path) } };
    const { upstream, head } = await statusOf(git);
    const known = await git.branchList().setListMode(ListBranchMode.REMOTE).call();
    const of = known.find((r) => r.name === `refs/remotes/${upstream?.name}`)?.objectId;
    return { value: { commits: of ? await logOf(git, max, path, { of, not: head }) : [] } };
  },

  branches: async ({ git }: Repo, _: Record<string, never>): Promise<Done<Branches>> => {
    const own = await git.branchList().call();
    const branches = own.map((r) => short(r.name) ?? r.name).sort();
    const { branch } = await headOf(git);
    const known = await git.branchList().setListMode(ListBranchMode.REMOTE).call();
    const remote = known
      .map((r) => r.name.replace(/^refs\/remotes\//, ""))
      .filter((name) => !name.endsWith("/HEAD") && !branches.includes(afterRemote(name)))
      .sort();
    return {
      value: {
        ...(branch ? { current: branch } : {}),
        branches,
        ...(remote.length ? { remote } : {}),
        tips: [...own, ...known].flatMap(({ name, objectId: id }) =>
          id && !name.endsWith("/HEAD")
            ? [{ name: name.replace(/^refs\/(heads|remotes)\//, ""), id }]
            : [],
        ),
      },
    };
  },

  createBranch: async ({ git }: Repo, { name, from }: { name: string; from?: string }) => {
    const create = git.branchCreate().setName(name);
    if (from) create.setStartPoint(from);
    await create.call();
    return { value: { name } };
  },

  deleteBranch: async ({ git }: Repo, { name, force }: { name: string; force: boolean }) => {
    try {
      await git.branchDelete().setBranchNames(name).setForce(force).call();
    } catch (e) {
      if (e instanceof NotMergedError) fail(DeleteBranch, "unmerged", { branch: name });
      throw e;
    }
    return { value: { name } };
  },

  switch: async ({ git }: Repo, { name, create }: { name: string; create: boolean }) => {
    const before = (await headOf(git)).head;
    // a branch only a remote has: a branch of that name is made, and follows it (as git does)
    const branches = await git.branchList().setListMode(ListBranchMode.ALL).call();
    const has = (ref: string) => branches.some((r) => r.name === ref);
    const theirs =
      create || has(`refs/heads/${name}`)
        ? undefined
        : branches
            .filter((r) => r.name.startsWith("refs/remotes/"))
            .map((r) => r.name.slice("refs/remotes/".length))
            .find((r) => r === name || afterRemote(r) === name);
    const checkout = git.checkout().setName(theirs ? afterRemote(theirs) : name);
    if (create || theirs) checkout.setCreateBranch(true);
    if (theirs) checkout.setStartPoint(theirs);
    const done = await checkout.call();
    // it answers a refusal, and throws none
    if (done.status === CheckoutStatus.CONFLICTS)
      throw new Error(
        done.conflicts.length
          ? `${done.conflicts.join(", ")}: changed here and not committed, and ${name} has another version. Commit or discard the changes first`
          : (done.message ?? `${name} could not be checked out`),
      );
    if (theirs) await git.branchSetUpstream().setUpstream(theirs).call();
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

  /** The commit a version names (a commit's id, a branch, a tag); none when it names no commit. */
  version: async ({ git }: Repo, { version }: { version: string }) => {
    const found = await git
      .revParse()
      .setRevision(`${version}^{commit}`)
      .call()
      .catch((e: unknown) => {
        if (e instanceof RefNotFoundError || e instanceof RevisionError) return undefined;
        throw e;
      });
    const [commit] = found ? await logOf(git, 1, undefined, { of: found.objectId }) : [];
    return { value: commit ? { commit } : ({} as { commit?: CommitInfo }) };
  },

  /** The entries of the folder `path` ("" the root) of a commit, by the folder's path; none when it
   * has no such folder. `deep`: those of the folders below too, the nearest first, while they are
   * no more than one answer takes. A link is a file that holds what it leads to. */
  folders: async (
    { git }: Repo,
    { commit, path, deep }: { commit: string; path: string; deep: boolean },
  ) => {
    const { commits, trees, blobs } = git.workingCopy.history;
    const folders: Record<string, VersionEntry[]> = {};
    let id: string | undefined = await commits.getTree(commit);
    for (const name of path.split("/").filter(Boolean)) {
      const entry = id && (await trees.getEntry(id, name));
      if (entry && entry.mode === SUBMODULE) return { value: { folders: { [path]: [] } } };
      if (!entry || entry.mode !== TREE) return { value: { folders } };
      id = entry.id;
    }
    const next = id ? [{ path, id }] : [];
    let count = 0;
    for (let at = next.shift(); at && (!count || count < MAX_ENTRIES); at = next.shift()) {
      const its: VersionEntry[] = [];
      for await (const { name, mode, id } of (await trees.load(at.id)) ?? []) {
        const inside = at.path ? `${at.path}/${name}` : name;
        if (mode === TREE) {
          its.push({ name });
          if (deep) next.push({ path: inside, id });
        } else if (mode === SUBMODULE) {
          its.push({ name });
          if (deep) folders[inside] = [];
        } else its.push({ name, size: await blobs.size(id) });
      }
      folders[at.path] = its;
      count += its.length + 1;
    }
    return { value: { folders } };
  },

  /** A file as a commit has it (`HEAD`: the last one), or `length` bytes of it from `start`: given
   * in parts; whether there is one. */
  file: async (
    { git, give }: Repo,
    {
      path,
      version,
      start = 0,
      length,
    }: { path: string; version: string; start?: number; length?: number },
  ) => {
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
    let at = 0;
    const end = length === undefined ? Number.POSITIVE_INFINITY : start + length;
    for await (const chunk of chunks) {
      const part = chunk.subarray(Math.max(0, start - at), Math.max(0, end - at));
      if (part.length) await give(part);
      at += chunk.length;
      if (at >= end) break;
    }
    return { value: true };
  },

  remotes: async ({ git }: Repo, _: Record<string, never>) => ({
    value: { remotes: await remotesOf(git) },
  }),

  contacted: async ({ git }: Repo, { remote, push }: { remote: string; push: boolean }) => ({
    value: (await contactedOf(git, remote, push)).join(" "),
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
    const urls = await checkedRemote(git, its, true);
    const current = its.branch ? (await headOf(git)).branch : await currentBranch(git, project);
    const name = its.branch ?? String(current);
    const followed = name === current ? (await statusOf(git)).upstream : undefined;
    // the branch it follows on that remote may have another name; one asked for by name goes to its
    // own, as `git push <remote> <branch>`
    const theirs =
      !its.branch && followed && !followed.gone && followed.name.startsWith(`${its.remote}/`)
        ? followed.name.slice(its.remote.length + 1)
        : name;
    const push = git
      .push()
      .setRemote(its.remote)
      .setRefSpecs(`refs/heads/${name}:refs/heads/${theirs}`);
    // one that follows none, or one that is gone, as `git push -u`: `status` counts the commits apart from now on
    if (name === current && (!followed || followed.gone)) push.setSetUpstream(true);
    if (its.force) push.setForce(true);
    sendToken(push, its.token, urls);
    const result = await signedIn(its.remote, () => push.call());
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

  fetch: async ({ git }: Repo, its: Exchange) => {
    const urls = await checkedRemote(git, its, false);
    // a branch deleted there is forgotten here
    const fetch = git.fetch().setRemote(its.remote).setRemoveDeletedRefs(true);
    sendToken(fetch, its.token, urls);
    const result = await signedIn(its.remote, () => fetch.call());
    const { branch } = await headOf(git);
    if (branch) await followRemote(git, its.remote, branch);
    return { value: { updates: result.trackingRefUpdates.map((u) => u.localRef) } };
  },

  pull: async ({ git, files, project }: Repo, its: Exchange) => {
    const urls = await checkedRemote(git, its, false);
    const name = its.branch ?? (await currentBranch(git, project));
    const before = await git.workingCopy.getHead();
    // fetch and merge: diverged branches are merged (git's `--no-rebase`), never refused
    const pull = git.pull().setRemote(its.remote).setRemoteBranchName(name).setRebase(false);
    // (a pull keeps a token to the URLs it is for by itself)
    const { token } = its;
    if (token) pull.setCredentialsForUrl((url) => (urls.includes(url) ? { token } : undefined));
    const result = await signedIn(its.remote, () => pull.call());
    await followRemote(git, its.remote, name);
    const status = String(result.mergeResult?.status ?? result.rebaseResult?.status ?? "");
    if (!result.successful) {
      // conflicts are written in the files: whoever shows them reads them again
      const changed = (await statusOf(git)).entries.map((e) => e.path);
      try {
        fail(Pull, "not-merged", { status });
      } catch (e) {
        throw new Wrote(e, changed);
      }
    }
    const head = await git.workingCopy.getHead();
    let changed: string[] = [];
    if (before && head) changed = await changedBetween(git, before, head);
    // the first pull into a new repository: every file it brought is news
    else if (head) changed = await filesOf(files);
    return { value: { ...(head ? { head } : {}), status }, changed };
  },
};

/** The most entries one answer of `folders` lists. */
const MAX_ENTRIES = 10_000;
const TREE = 0o040000;
/** A repository inside: only its commit's id is here, none of its files. */
const SUBMODULE = 0o160000;

/** The files a first checkout brought before it failed, as they were checked out. */
export async function broughtBy(git: Git) {
  const { head } = await headOf(git);
  if (!head) return [];
  // (a checkout writes its index last: without one, every file would look like another's)
  await git.reset().call();
  const others = new Set((await statusOf(git)).entries.map((e) => e.path));
  return (await changedBetween(git, EMPTY_TREE, head)).filter((path) => !others.has(path));
}

/** Removes the files at `paths`, and the folders that this leaves empty. */
export async function takenBack(files: FilesApi, paths: string[]) {
  const folders = new Set<string>();
  for (const path of paths) {
    await files.remove(`/${path}`);
    for (let at = path.lastIndexOf("/"); at > 0; at = path.lastIndexOf("/", at - 1))
      folders.add(path.slice(0, at));
  }
  // the deepest first
  for (const folder of [...folders].sort((a, b) => b.length - a.length)) {
    let empty = await files.exists(`/${folder}`);
    if (empty) for await (const _ of files.list(`/${folder}`)) empty = false;
    if (empty) await files.remove(`/${folder}`);
  }
}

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

  /** `git clone` into the project's folder, which holds no file. */
  clone: async (
    files: FilesApi,
    { url, token }: { url: string; token?: string },
    { project, options }: { project: string; options: GitOptions },
  ) => {
    assertRemoteUrl(url);
    for await (const { name } of files.list("/"))
      if (name !== TRASH) fail(Clone, "not-empty", { project });
    try {
      await making.init(files, {});
      const git = await openRepository(files, project, options);
      try {
        const remote = "origin";
        await git.remoteAdd().setName(remote).setUri(url).call();
        const list = git.lsRemote().setRemote(remote);
        const urls = await checkedRemote(git, { remote, token, to: url }, false);
        sendToken(list, token, urls);
        const { refs, defaultBranch } = await signedIn(url, () => list.call());
        const branch = short(defaultBranch) ?? "main";
        await git.workingCopy.setHead(`refs/heads/${branch}`);
        // (a repository of no commit yet has nothing to pull)
        if (refs.some((r) => r.name === `refs/heads/${branch}`))
          await operations.pull(
            { git, files, project, give: async () => {} },
            { remote, branch, token, to: url },
          );
        return { value: { branch }, changed: await filesOf(files) };
      } finally {
        await git.close?.();
      }
    } catch (e) {
      // a clone that failed leaves no repository, nor the files it brought; what others put in
      // the folder meanwhile stays
      const git = await openRepository(files, project, options).catch(() => undefined);
      const brought = git ? await broughtBy(git).catch(() => []) : [];
      await git?.close?.();
      await takenBack(files, brought);
      await files.remove("/.git");
      throw e;
    }
  },
};
