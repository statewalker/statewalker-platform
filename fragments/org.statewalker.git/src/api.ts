// The git fragment's public contract (statewalker/statewalker-root#858, the projects ADR's
// decision 13): a project's history in its own `.git`, read and written as git's own layout on
// webrun-vcs, so the git CLI and GitHub keep working with it. Every command names its project;
// what it reads or writes in `.git` is the caller's to reach there (path rules: agents see no
// `.git` unless the owner grants it). In the fragment declaration API (ADR
// fragment-declaration-api, amended 2026-12-21; statewalker/statewalker-root#1020): every key
// from `declare(ID)`, each command's title, input, output and errors in core.sdk's schema
// builders, plain JSON Schema as they are.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.git";
const { command, adapter, key } = declare(ID);

/** The most commits (or checkpoints) one call lists. */
export const MAX_LOG = 1000;

// ---- the shapes the commands answer

const FileStateSchema = s.enum([
  "added",
  "changed",
  "modified",
  "removed",
  "missing",
  "untracked",
  "conflicting",
]);
/** A path's state in the working tree against HEAD and the index, as `git status` says it. */
export type FileState = Infer<typeof FileStateSchema>;

const StatusEntrySchema = s.object({
  /** The path in the project, without a leading slash ("src/a.ts"). */
  path: s.string(),
  state: FileStateSchema,
});
export type StatusEntry = Infer<typeof StatusEntrySchema>;

const StatusSchema = s.object({
  /** The current branch's short name; absent when HEAD is detached. */
  branch: s.optional(s.string()),
  /** HEAD's commit; absent before the first commit. */
  head: s.optional(s.string()),
  clean: s.boolean(),
  entries: s.array(StatusEntrySchema),
});
export type Status = Infer<typeof StatusSchema>;

const CommitInfoSchema = s.object({
  id: s.string(),
  message: s.string(),
  author: s.string(),
  email: s.string(),
  /** The author's time (ms). */
  at: s.number(),
  parents: s.array(s.string()),
});
export type CommitInfo = Infer<typeof CommitInfoSchema>;

const BranchesSchema = s.object({
  current: s.optional(s.string()),
  branches: s.array(s.string()),
});
export type Branches = Infer<typeof BranchesSchema>;

const RemoteSchema = s.object({ name: s.string(), url: s.string() });
export type Remote = Infer<typeof RemoteSchema>;

const CheckpointSchema = s.object({
  id: s.string(),
  message: s.string(),
  /** When it was taken (ms). */
  at: s.number(),
});
export type Checkpoint = Infer<typeof CheckpointSchema>;

// ---- the arguments

const described = (text: string) => s.string({ description: text });
const project = s.string({
  minLength: 1,
  description: "The project: a mount's name (notes) or a project folder's URI",
});
const path = s.string({ minLength: 1, description: "A path in the project (src/a.ts)" });
const paths = s.array(s.string({ minLength: 1 }), {
  minItems: 1,
  description: "Paths in the project (src/a.ts), at least one",
});
const branch = s.string({ minLength: 1, description: "A branch's short name (main)" });
const flag = (text: string) => s.optional(s.boolean({ description: text }));
const max = s.optional(
  s.integer({
    minimum: 1,
    maximum: MAX_LOG,
    description: `How many to list, the newest first (1 to ${MAX_LOG})`,
  }),
);
/** A credential: a token sent as git hosts take it, or `vault:<key>` (the owner's vault). */
const token = s.optional(described("A token for the remote (or vault:<key>)"));
const remote = s.string({ minLength: 1, description: "A remote's name (origin)" });

// ---- the errors: each command declares those it may end with (`fail`), its message the
// description (`{field}` from the data), translated as `error.<code>`

const errors = {
  "unknown-project": s.object({ project: s.string() }, { description: 'No project "{project}"' }),
  "not-a-repository": s.object(
    { project: s.string() },
    { description: "{project} is not a repository (git init)" },
  ),
  refused: s.object(
    { project: s.string(), reason: s.string() },
    { description: "Git refused it in {project}: {reason}" },
  ),
  "unknown-remote": s.object({ remote: s.string() }, { description: 'No remote "{remote}"' }),
  detached: s.object({ project: s.string() }, { description: "HEAD is detached: name the branch" }),
  "push-refused": s.object(
    { updates: s.string() },
    { description: "The push was refused: {updates}" },
  ),
  "not-merged": s.object(
    { status: s.string() },
    { description: "The pull did not merge: {status}" },
  ),
  "unknown-checkpoint": s.object(
    { id: s.string(), project: s.string() },
    { description: 'No checkpoint "{id}" of {project}' },
  ),
  "no-project": s.object({}, { description: "No project to show" }),
};
const { "unknown-project": unknownProject, "not-a-repository": notARepository, refused } = errors;
/** What every command on a project's repository may end with. */
const onRepo = { "unknown-project": unknownProject, "not-a-repository": notARepository, refused };

const tools = { expose: ["agent", "mcp"] as const };

/** Makes the project a repository (`git init`), or reopens the one it is. */
export const Init = command("init", {
  title: "Git: Init",
  description: "Makes a project a git repository.",
  categories: ["Git"],
  tags: ["git.commit"],
  keywords: ["repository", "create", "version control"],
  ...tools,
  input: { project, branch: s.optional(branch) },
  output: s.object({ created: s.boolean() }),
  errors: { "unknown-project": unknownProject },
});
export const GetStatus = command("status", {
  title: "Git: Status",
  description: "Lists the files changed since the last commit, and the current branch.",
  categories: ["Git"],
  tags: ["git.inspect"],
  keywords: ["changes", "modified", "version control"],
  access: "read",
  ...tools,
  input: { project },
  output: StatusSchema,
  errors: onRepo,
});
/** The working tree's changes against the index (`staged`: the index's against HEAD), as unified
 * diff text; `path` narrows it to one file. */
export const Diff = command("diff", {
  title: "Git: Diff",
  description: "Shows the lines changed since the last commit, in the project or in one file.",
  categories: ["Git"],
  tags: ["git.inspect"],
  keywords: ["changes", "compare", "patch", "version control"],
  access: "read",
  ...tools,
  input: {
    project,
    path: s.optional(path),
    staged: flag("The index's changes against HEAD instead"),
  },
  output: s.object({ text: s.string() }),
  errors: onRepo,
});
/** Records the changes: with `paths`, those paths; without, every change (`git add -A`). */
export const Commit = command("commit", {
  title: "Git: Commit",
  description: "Records the changes of a project, all or some files, with a message.",
  categories: ["Git"],
  tags: ["git.commit"],
  keywords: ["save", "changes", "version control"],
  ...tools,
  input: {
    project,
    message: s.string({ pattern: /\S/, description: "The commit message (not empty)" }),
    paths: s.optional(
      s.array(s.string(), { description: "Paths in the project (every change if none)" }),
    ),
    author: s.optional(described("The author's name (the caller's by default)")),
    email: s.optional(described("The author's email")),
  },
  output: s.object({ id: s.string() }),
  errors: onRepo,
});
export const Log = command("log", {
  title: "Git: Log",
  description: "Lists the latest commits of a project.",
  categories: ["Git"],
  tags: ["git.inspect"],
  keywords: ["history", "changes", "version control"],
  access: "read",
  ...tools,
  input: { project, max, path: s.optional(path) },
  output: s.object({ commits: s.array(CommitInfoSchema) }),
  errors: onRepo,
});
export const ListBranches = command("branches", {
  title: "Git: Branches",
  description: "Lists the branches of a project.",
  categories: ["Git"],
  tags: ["git.inspect"],
  keywords: ["version control"],
  access: "read",
  ...tools,
  input: { project },
  output: BranchesSchema,
  errors: onRepo,
});
export const CreateBranch = command("branch-create", {
  title: "Git: New Branch",
  description: "Makes a new branch.",
  categories: ["Git"],
  tags: ["git.branches"],
  keywords: ["version control"],
  ...tools,
  input: {
    project,
    name: branch,
    from: s.optional(described("A commit or branch (HEAD by default)")),
  },
  output: s.object({ name: s.string() }),
  errors: onRepo,
});
export const DeleteBranch = command("branch-delete", {
  title: "Git: Delete Branch",
  description: "Deletes a branch.",
  categories: ["Git"],
  tags: ["git.branches"],
  keywords: ["remove", "version control"],
  ...tools,
  input: { project, name: branch, force: flag("Delete it even if it is not merged") },
  output: s.object({ name: s.string() }),
  errors: onRepo,
});
/** Checks a branch out (`git switch`); `create` makes it first, from HEAD. */
export const Switch = command("switch", {
  title: "Git: Switch Branch",
  description: "Switches a project to another branch, made first when asked.",
  categories: ["Git"],
  tags: ["git.branches"],
  keywords: ["checkout", "version control"],
  ...tools,
  input: { project, name: branch, create: flag("Make the branch first, from HEAD") },
  output: s.object({ branch: s.string() }),
  errors: onRepo,
});
/** Puts paths back (`git restore`): from the index, or from `source` (a commit or branch);
 * `staged` restores the index instead of the working tree. */
export const Restore = command("restore", {
  title: "Git: Restore",
  description: "Puts files back as they were in the last commit, or in another one.",
  categories: ["Git"],
  tags: ["git.commit"],
  keywords: ["undo", "revert", "discard", "checkout", "version control"],
  ...tools,
  input: {
    project,
    paths,
    source: s.optional(described("A commit or branch to restore from (the index by default)")),
    staged: flag("Restore the index instead of the working tree"),
  },
  output: s.object({ paths: s.array(s.string()) }),
  errors: onRepo,
});

// ---- remotes: push and pull over smart HTTP (`https://…`) and HTTPeers (`httpeers://<peer>/…`,
// smart HTTP over the mesh, through the `GitMesh` adapter). A remote's URL is never a path or
// `file://`: the host's own files are no remote.

export const ListRemotes = command("remotes", {
  title: "Git: Remotes",
  description: "Lists the remote repositories of a project.",
  categories: ["Git"],
  tags: ["git.inspect"],
  keywords: ["github", "server", "origin"],
  access: "read",
  ...tools,
  input: { project },
  output: s.object({ remotes: s.array(RemoteSchema) }),
  errors: onRepo,
});
export const AddRemote = command("remote-add", {
  title: "Git: Add Remote",
  description: "Adds a remote repository to a project.",
  categories: ["Git"],
  tags: ["git.remotes"],
  keywords: ["github", "server", "origin"],
  ...tools,
  input: {
    project,
    name: remote,
    url: described("The remote's URL (https://…, httpeers://<peer>/…)"),
  },
  output: RemoteSchema,
  errors: onRepo,
});
export const RemoveRemote = command("remote-remove", {
  title: "Git: Remove Remote",
  description: "Takes a remote repository away from a project.",
  categories: ["Git"],
  tags: ["git.remotes"],
  keywords: ["github", "server", "origin"],
  ...tools,
  input: { project, name: remote },
  output: s.object({ name: s.string() }),
  errors: onRepo,
});
/** Pushes a branch (the current one by default) to the remote's branch of the same name. */
export const Push = command("push", {
  title: "Git: Push",
  description: "Sends the commits of a branch to the remote repository.",
  categories: ["Git"],
  tags: ["git.remotes"],
  keywords: ["publish", "upload", "github"],
  ...tools,
  input: {
    project,
    remote: s.optional(remote),
    branch: s.optional(branch),
    force: flag("Push even if the remote's branch is not an ancestor"),
    token,
  },
  output: s.object({ updates: s.array(s.object({ ref: s.string(), status: s.string() })) }),
  errors: {
    ...onRepo,
    "unknown-remote": errors["unknown-remote"],
    detached: errors.detached,
    "push-refused": errors["push-refused"],
  },
});
/** Fetches the remote's branch (the current one's name by default) and merges it. */
export const Pull = command("pull", {
  title: "Git: Pull",
  description: "Gets the commits of the remote repository and merges them.",
  categories: ["Git"],
  tags: ["git.remotes"],
  keywords: ["fetch", "update", "download", "github"],
  ...tools,
  input: { project, remote: s.optional(remote), branch: s.optional(branch), token },
  output: s.object({ head: s.optional(s.string()), status: s.string() }),
  errors: {
    ...onRepo,
    "unknown-remote": errors["unknown-remote"],
    detached: errors.detached,
    "not-merged": errors["not-merged"],
  },
});

/** A mesh the runtime belongs to, for `httpeers://<peer>/<repo>` remotes: whatever joins the
 * runtime to an HTTPeers mesh provides it on the workspace. `fetch` reaches a peer at
 * `peerUrl(peer)`; `token` is this member's membership token, unless `fetch` adds it itself. */
export interface GitMeshApi {
  fetch(request: Request): Promise<Response>;
  peerUrl(peer: string): string;
  token?(): Promise<string>;
}
export const GitMesh = adapter<GitMeshApi>("mesh");

// ---- a repository served to a peer: git's smart HTTP, for whatever carries it there

/** A request of git's smart HTTP to a project's repository. */
export interface GitServerRequest {
  method: string;
  /** The path after the repository: `/info/refs`, `/git-upload-pack` or `/git-receive-pack`. */
  path: string;
  /** `service` on `/info/refs`; nothing else. */
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: Uint8Array;
}
export interface GitServerResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array;
}
/** A project's repository for a peer who pulls or pushes, as the caller (whom the peer acts for):
 * its `.git` must be theirs, and the whole project, since a pack carries whole trees and their
 * history. The folder is a working copy: its changes are committed before an answer, and its
 * files follow a push. Refusals are 403s and 404s. */
export interface GitServerApi {
  /** Refuses (403) unless the caller may read (write) every entry of the project. */
  assertWhole(project: string, need: "read" | "write"): Promise<void>;
  /** Answers one request; a push only with `push`, and only of paths the caller may write. */
  serve(
    project: string,
    request: GitServerRequest,
    options: { push: boolean },
  ): Promise<GitServerResponse>;
}
export const GitServer = adapter<GitServerApi>("server");

// ---- checkpoints: snapshots of a project taken before an agent runs, in a hidden repository of
// the fragment's instance (never the project's `.git`). Not exposed to agents; their access is
// the caller's at `<project>/.statewalker-checkpoints` (no file there), which the fragment's
// default rule hides from agents, as `.git`.

/** The URI checkpoints' access is decided at, in a project: `resource://<p>/<CHECKPOINTS>`. */
export const CHECKPOINTS = ".statewalker-checkpoints";

export const ListCheckpoints = command("checkpoints", {
  title: "Git: Checkpoints",
  access: "read",
  input: { project, max },
  output: s.object({ checkpoints: s.array(CheckpointSchema) }),
  errors: { "unknown-project": unknownProject },
});
/** Takes a checkpoint now; `taken` false when nothing changed since the last one (its id). */
export const TakeCheckpoint = command("checkpoint", {
  title: "Git: Take a Checkpoint",
  input: { project, message: s.optional(described("What the checkpoint is of")) },
  output: s.object({ id: s.string(), taken: s.boolean() }),
  errors: { "unknown-project": unknownProject },
});
/** Puts the project's files back as a checkpoint holds them; `before` is the checkpoint taken of
 * the state it replaced (restore it to undo). */
export const RestoreCheckpoint = command("checkpoint-restore", {
  title: "Git: Restore a Checkpoint",
  input: {
    project,
    id: s.string({ minLength: 1, description: "The checkpoint's id" }),
  },
  output: s.object({ before: s.string(), paths: s.array(s.string()) }),
  errors: {
    "unknown-project": unknownProject,
    "unknown-checkpoint": errors["unknown-checkpoint"],
  },
});

// ---- the history view: a member's (`params.user`), per project (`params.project`); its data
// is filled as that member (their path rules), by the Show command and by each of its actions.

/** The history view's component (the client half's). */
export const GIT_PANEL = "GitPanel";
export const HISTORY_TYPE = key("history");
/** A member's history view of a project ("": the one that follows the project they work in); the
 * runtime's own work has its own. */
export const historyView = (user: string, project: string) =>
  `git-${user ? `${encodeURIComponent(user)}-` : ""}${encodeURIComponent(project)}`;
export const HISTORY_VIEW_PREFIX = "git-";

/** Opens the caller's history view of a project; by default the one that follows the project they
 * work in, the first until they work in one. */
export const ShowHistory = command("show", {
  title: "Git",
  access: "read",
  input: { project: s.optional(project) },
  output: s.object({ surfaceId: s.string() }),
  errors: { "unknown-project": unknownProject, "no-project": errors["no-project"] },
});
