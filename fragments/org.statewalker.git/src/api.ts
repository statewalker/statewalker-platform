// The git fragment's public contract (statewalker/statewalker-root#858, the projects ADR's
// decision 13): a project's history in its own `.git`, read and written as git's own layout on
// webrun-vcs, so the git CLI and GitHub keep working with it. Every command names its project;
// what it reads or writes in `.git` is the caller's to reach there (path rules). Agents see no `.git`
// unless the owner grants it: they are told the history, and commit when their person allows it. In the fragment declaration API (ADR
// fragment-declaration-api, amended 2026-12-21; statewalker/statewalker-root#1020): every key
// from `declare(ID)`, each command's title, input, output and errors in core.sdk's schema
// builders, plain JSON Schema as they are.

import { SENDS_OUT } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import { ASK_FIRST } from "@statewalker/fragment.assistant/api";
import { AGENT_ASKED } from "@statewalker/system.workbench/api";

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
  /** The two columns of `git status --short`, each absent when nothing changed there: what is
   * staged (the index against HEAD) and what is not (the working tree against the index). A file
   * may have both; a conflict is `U`, a new file `?`. */
  staged: s.optional(s.string()),
  unstaged: s.optional(s.string()),
});
export type StatusEntry = Infer<typeof StatusEntrySchema>;

const StatusSchema = s.object({
  /** The current branch's short name; absent when HEAD is detached. */
  branch: s.optional(s.string()),
  /** HEAD's commit; absent before the first commit. */
  head: s.optional(s.string()),
  clean: s.boolean(),
  /** A new folder is one entry, named with a "/" at its end. */
  entries: s.array(StatusEntrySchema),
  /** Asked for: the files and folders the ignore rules leave out, a folder as one. */
  ignored: s.optional(s.array(s.string())),
  /** The remote's branch this one follows ("origin/main"), as last fetched, and how many commits
   * each has that the other has not. `gone`: the remote has no such branch (yet, or any more). */
  upstream: s.optional(
    s.object({ name: s.string(), ahead: s.number(), behind: s.number(), gone: s.boolean() }),
  ),
  /** A merge waits for its conflicts to be resolved and to be committed: the branch it merges. */
  merging: s.optional(s.string()),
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
  /** The remotes' branches with none of the same name here (origin/topic): switching to one makes
   * the branch. */
  remote: s.optional(s.array(s.string())),
  /** The last commit of each branch, here (main) and on the remotes as last fetched (origin/main). */
  tips: s.optional(s.array(s.object({ name: s.string(), id: s.string() }))),
});
export type Branches = Infer<typeof BranchesSchema>;

const RemoteSchema = s.object({ name: s.string(), url: s.string() });
export type Remote = Infer<typeof RemoteSchema>;

const CommitFileSchema = s.object({
  path: s.string(),
  /** git's letter: `A` added, `M` modified, `D` deleted, `R` renamed, `C` copied. */
  change: s.string(),
  /** A renamed or copied file's path before. */
  from: s.optional(s.string()),
});
/** A file a commit changed. */
export type CommitFile = Infer<typeof CommitFileSchema>;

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
  description:
    "The project: its name, or its folder's URI (resource://…); a storage's name (notes) for a repository at its top",
});
const path = s.string({ minLength: 1, description: "A path in the project (src/a.ts)" });
const paths = s.array(s.string({ minLength: 1 }), {
  minItems: 1,
  description: "Paths in the project (src/a.ts), at least one",
});
const branch = s.string({ minLength: 1, description: "A branch's short name (main)" });
const flag = (text: string) => s.optional(s.boolean({ description: text }));
const confirm = flag(
  "false: does not ask once more, for an agent whose call was approved already; what is lost cannot be brought back",
);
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
  /** The remote wants a token, or refuses the one given. */
  "needs-token": s.object(
    { remote: s.string() },
    { description: "{remote} asks who you are: give a token it accepts" },
  ),
  "push-refused": s.object(
    { updates: s.string() },
    { description: "The push was refused: {updates}" },
  ),
  "not-merged": s.object(
    { status: s.string() },
    { description: "The pull did not merge: {status}" },
  ),
  unmerged: s.object(
    { branch: s.string() },
    { description: "The branch {branch} has commits that are not merged" },
  ),
  "unknown-checkpoint": s.object(
    { id: s.string(), project: s.string() },
    { description: 'No checkpoint "{id}" of {project}' },
  ),
  "no-project": s.object({}, { description: "No project to show" }),
  "unknown-version": s.object(
    { project: s.string(), version: s.string() },
    { description: '{project} has no version "{version}"' },
  ),
  "not-a-version": s.object(
    { uri: s.string() },
    { description: "{uri} is in no version opened as a folder" },
  ),
};
const { "unknown-project": unknownProject, "not-a-repository": notARepository, refused } = errors;
/** What every command on a project's repository may end with. */
const onRepo = { "unknown-project": unknownProject, "not-a-repository": notARepository, refused };

/** What a command that asks first may end with, besides. */
const asking = {
  "nobody-to-ask": s.object(
    {},
    {
      description:
        "Nobody is there to ask: open the application's page, or pass confirm: false once the person agreed",
    },
  ),
};

const tools = { expose: ["agent", "mcp"] as const };

/** Makes the project a repository (`git init`), or reopens the one it is. */
export const Init = command("init", {
  title: "Git: Init",
  description:
    "Makes a project a git repository. Without a .gitignore, it gets one that leaves out what its builds write.",
  categories: ["Development"],
  tags: ["git.write.commits"],
  keywords: ["repository", "create", "version control"],
  ...tools,
  input: { project, branch: s.optional(branch) },
  output: s.object({ created: s.boolean() }),
  errors: { "unknown-project": unknownProject, refused },
});
export const GetStatus = command("status", {
  title: "Git: Status",
  description: "Lists the files changed since the last commit, and the current branch.",
  categories: ["Development"],
  tags: ["git.read"],
  keywords: ["changes", "modified", "version control"],
  access: "read",
  ...tools,
  input: { project, ignored: flag("Also what .gitignore leaves out") },
  output: StatusSchema,
  errors: onRepo,
});
/** The working tree's changes against the index (`staged`: the index's against HEAD), as unified
 * diff text; `path` narrows it to one file. */
export const Diff = command("diff", {
  title: "Git: Diff",
  description: "Shows the lines changed since the last commit, in the project or in one file.",
  categories: ["Development"],
  tags: ["git.read"],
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
/** Records the changes: with `paths`, those paths; with `staged`, what is staged and nothing else;
 * without either, every change (`git add -A`). An agent's call asks its person first (`ASK_FIRST`),
 * and only a call they allowed reaches a `.git` that no rule opened to agents. */
export const Commit = command("commit", {
  title: "Git: Commit",
  description: "Records the changes of a project, all or some files, with a message.",
  categories: ["Development"],
  tags: ["git.write.commits", ASK_FIRST],
  keywords: ["save", "changes", "version control"],
  ...tools,
  input: {
    project,
    message: s.string({ pattern: /\S/, description: "The commit message (not empty)" }),
    paths: s.optional(
      s.array(s.string(), { description: "Paths in the project (every change if none)" }),
    ),
    staged: flag("Only what is staged"),
    amend: flag("Replace the last commit instead of adding one"),
    author: s.optional(described("The author's name (the caller's by default)")),
    email: s.optional(described("The author's email")),
  },
  output: s.object({ id: s.string() }),
  errors: onRepo,
});
export const Log = command("log", {
  title: "Git: Log",
  description: "Lists the latest commits of a project.",
  categories: ["Development"],
  tags: ["git.read"],
  keywords: ["history", "changes", "version control"],
  access: "read",
  ...tools,
  input: {
    project,
    max,
    path: s.optional(path),
    incoming: s.optional(
      s.boolean({ description: "Only the remote branch's commits, as last fetched, not here yet" }),
    ),
  },
  output: s.object({ commits: s.array(CommitInfoSchema) }),
  errors: onRepo,
});
export const ListBranches = command("branches", {
  title: "Git: Branches",
  description: "Lists the branches of a project.",
  categories: ["Development"],
  tags: ["git.read"],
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
  categories: ["Development"],
  tags: ["git.write.branches"],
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
  categories: ["Development"],
  tags: ["git.write.branches"],
  keywords: ["remove", "version control"],
  ...tools,
  input: { project, name: branch, force: flag("Delete it even if it is not merged"), confirm },
  /** `kept`: the person asked chose to keep it. */
  output: s.object({ name: s.string(), kept: s.optional(s.boolean()) }),
  errors: { ...onRepo, ...asking, unmerged: errors.unmerged },
});
/** Checks a branch out (`git switch`); `create` makes it first, from HEAD. */
export const Switch = command("switch", {
  title: "Git: Switch Branch",
  description: "Switches a project to another branch, made first when asked.",
  categories: ["Development"],
  tags: ["git.write.branches"],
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
  categories: ["Development"],
  tags: ["git.write.commits"],
  keywords: ["undo", "revert", "discard", "checkout", "version control"],
  ...tools,
  input: {
    project,
    paths,
    source: s.optional(described("A commit or branch to restore from (the index by default)")),
    staged: flag("Restore the index instead of the working tree"),
    confirm,
  },
  output: s.object({ paths: s.array(s.string()) }),
  errors: { ...onRepo, ...asking },
});

/** Puts changes in the index (`git add`): with no paths, every change. A conflicting file staged is
 * resolved, as it is now. */
export const Stage = command("stage", {
  title: "Git: Stage Changes",
  description: "Stages files for the next commit, all changes or some files.",
  categories: ["Development"],
  tags: ["git.write.commits"],
  keywords: ["add", "index", "version control"],
  ...tools,
  input: {
    project,
    paths: s.optional(paths),
    ask: flag("Ask the person first, on their page, about files that still hold conflict marks"),
  },
  output: s.object({ paths: s.array(s.string()) }),
  errors: { ...onRepo, ...asking },
});
/** Takes changes out of the index (`git restore --staged`), leaving the files as they are. */
export const Unstage = command("unstage", {
  title: "Git: Unstage Changes",
  description: "Takes files out of the next commit; the files stay as they are.",
  categories: ["Development"],
  tags: ["git.write.commits"],
  keywords: ["reset", "index", "version control"],
  ...tools,
  input: { project, paths: s.optional(paths) },
  output: s.object({ paths: s.array(s.string()) }),
  errors: onRepo,
});
/** Undoes the changes of files that are not staged: a tracked file goes back to what is staged, or
 * else to the last commit, a new one is deleted. What is lost is in no commit. */
export const Discard = command("discard", {
  title: "Git: Discard Changes",
  description:
    "Throws away the changes of files that are not staged: tracked files go back, new files are deleted.",
  categories: ["Development"],
  tags: ["git.write.commits"],
  keywords: ["undo", "revert", "clean", "checkout", "version control"],
  ...tools,
  input: { project, paths, confirm },
  output: s.object({ paths: s.array(s.string()) }),
  errors: { ...onRepo, ...asking },
});
/** Resolves conflicting files with one side, whole: `ours` the branch's, `theirs` what is merged
 * into it. One edited by hand is resolved by staging it. */
export const Resolve = command("resolve", {
  title: "Git: Resolve Conflicts",
  description: "Resolves conflicting files by taking one side: the current branch's or the other.",
  categories: ["Development"],
  tags: ["git.write.branches"],
  keywords: ["conflict", "merge", "ours", "theirs"],
  ...tools,
  input: {
    project,
    paths,
    side: s.enum(["ours", "theirs"], {
      description: "ours: the current branch's version; theirs: the merged branch's",
    }),
    confirm,
  },
  output: s.object({ paths: s.array(s.string()) }),
  errors: { ...onRepo, ...asking },
});
/** Merges a branch into the current one. Conflicts are no failure: they are named, and wait in the
 * files (`Resolve`, `Stage`, then `Commit`; or `AbortMerge`). */
export const Merge = command("merge", {
  title: "Git: Merge Branch",
  description: "Merges another branch into the current one.",
  categories: ["Development"],
  tags: ["git.write.branches"],
  keywords: ["join", "combine", "version control"],
  ...tools,
  input: { project, name: branch },
  output: s.object({ status: s.string(), conflicts: s.array(s.string()) }),
  errors: onRepo,
});
/** Gives up a merge under way: the files go back to what they were before it. */
export const AbortMerge = command("merge-abort", {
  title: "Git: Abort Merge",
  description: "Gives up a merge with conflicts and puts the files back as before it.",
  categories: ["Development"],
  tags: ["git.write.branches"],
  keywords: ["cancel", "conflict", "undo", "version control"],
  ...tools,
  input: { project, confirm },
  output: s.object({ aborted: s.boolean() }),
  errors: { ...onRepo, ...asking },
});
/** Opens a file's changes side by side (org.statewalker.compare): the last commit and now, or
 * what `commit` did to it. */
export const OpenChanges = command("open-changes", {
  title: "Git: Open Changes",
  categories: ["Development"],
  tags: ["git"],
  access: "read",
  input: {
    project,
    path,
    commit: s.optional(described("A commit's id: what it changed in the file")),
    page: s.optional(described("The page that asks: the comparison comes to the front there")),
  },
  output: s.object({}),
  errors: onRepo,
});
/** The files a commit changed, against its first parent (every file of a first commit). */
export const ListCommitFiles = command("commit-files", {
  title: "Git: Files of a Commit",
  description: "Lists the files a commit changed.",
  categories: ["Development"],
  tags: ["git.read"],
  keywords: ["history", "show", "changes", "version control"],
  access: "read",
  ...tools,
  input: { project, id: described("The commit (its id, or a branch)") },
  output: s.object({ files: s.array(CommitFileSchema), parent: s.optional(s.string()) }),
  errors: onRepo,
});
/** Opens a version of the project as a folder beside the project's own (`doc-ab34eh1` beside
 * `doc`), or finds it open: read-only, read from the repository without a copy, and for a time. */
export const OpenVersion = command("open-version", {
  title: "Git: Open a Version as a Folder",
  description:
    "Mounts a version of a project, read-only, as a folder next to the project's own, until it is closed.",
  categories: ["Development"],
  tags: ["git.write.versions"],
  keywords: ["history", "checkout", "worktree", "commit", "browse"],
  ...tools,
  input: {
    project,
    version: s.string({
      minLength: 1,
      description: "The version: a commit's id, a branch or a tag",
    }),
  },
  output: s.object({
    /** The folder's URI. */
    uri: s.string(),
    name: s.string(),
    /** The commit's id. */
    id: s.string(),
  }),
  errors: { ...onRepo, "unknown-version": errors["unknown-version"] },
});
export const CloseVersion = command("close-version", {
  title: "Git: Close a Version",
  description: "Takes away the folder of a version; the repository keeps the version.",
  categories: ["Development"],
  tags: ["git.write.versions"],
  keywords: ["history", "unmount", "worktree"],
  ...tools,
  input: { uri: s.string({ minLength: 1, description: "The version's folder, or a file in it" }) },
  output: s.object({ uri: s.string() }),
  errors: { "not-a-version": errors["not-a-version"] },
});
/** Leaves files or folders out of git: lines added to the project's `.gitignore`. */
export const Ignore = command("ignore", {
  title: "Git: Add to .gitignore",
  description: "Leaves files or folders out of git, by lines in the project's .gitignore.",
  categories: ["Development"],
  tags: ["git.write.commits"],
  keywords: ["exclude", "untracked", "version control"],
  ...tools,
  input: { project, paths },
  output: s.object({ lines: s.array(s.string()) }),
  errors: { "unknown-project": unknownProject },
});

// ---- remotes: push and pull over smart HTTP (`https://…`) and HTTPeers (`httpeers://<peer>/…`,
// smart HTTP over the mesh, through the `GitMesh` adapter). A remote's URL is never a path or
// `file://`: the host's own files are no remote.

export const ListRemotes = command("remotes", {
  title: "Git: Remotes",
  description: "Lists the remote repositories of a project.",
  categories: ["Development"],
  tags: ["git.read"],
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
  categories: ["Development"],
  tags: ["git.write.remotes", SENDS_OUT],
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
  categories: ["Development"],
  tags: ["git.write.remotes"],
  keywords: ["github", "server", "origin"],
  ...tools,
  input: { project, name: remote },
  output: s.object({ name: s.string() }),
  errors: { ...onRepo, ...AGENT_ASKED },
});
/** Pushes a branch (the current one by default) to the remote's branch of the same name. */
export const Push = command("push", {
  title: "Git: Push",
  description: "Sends the commits of a branch to the remote repository.",
  categories: ["Development"],
  tags: ["git.share"],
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
    ...AGENT_ASKED,
    "unknown-remote": errors["unknown-remote"],
    "needs-token": errors["needs-token"],
    detached: errors.detached,
    "push-refused": errors["push-refused"],
  },
});
/** Learns what the remote has (`git fetch`): the files and the branches stay as they are, `status`
 * counts the commits to pull. */
export const Fetch = command("fetch", {
  title: "Git: Fetch",
  description: "Learns which commits the remote repository has, without merging them.",
  categories: ["Development"],
  tags: ["git.write.remotes", SENDS_OUT],
  keywords: ["update", "download", "github"],
  ...tools,
  input: { project, remote: s.optional(remote), token },
  output: s.object({ updates: s.array(s.string()) }),
  errors: {
    ...onRepo,
    "unknown-remote": errors["unknown-remote"],
    "needs-token": errors["needs-token"],
  },
});
/** Pulls, then pushes, the current branch: one the remote does not have yet is published. */
export const Sync = command("sync", {
  title: "Git: Synchronize",
  description: "Pulls the commits of the remote repository, then pushes one's own.",
  categories: ["Development"],
  tags: ["git.share"],
  keywords: ["pull", "push", "publish", "github"],
  ...tools,
  input: { project, remote: s.optional(remote), token },
  output: s.object({ pulled: s.boolean(), pushed: s.boolean() }),
  errors: {
    ...onRepo,
    "unknown-remote": errors["unknown-remote"],
    "needs-token": errors["needs-token"],
    detached: errors.detached,
    "push-refused": errors["push-refused"],
    "not-merged": errors["not-merged"],
  },
});
/** Makes a project the copy of a remote repository (`git clone`), on the remote's branch. The
 * project's folder holds no file yet. */
export const Clone = command("clone", {
  title: "Git: Clone Repository",
  description: "Copies a remote repository, its files and its history, into an empty project.",
  categories: ["Development"],
  tags: ["git.write.remotes", SENDS_OUT],
  keywords: ["download", "checkout", "github"],
  ...tools,
  input: {
    project,
    url: described("The repository's URL (https://…, httpeers://<peer>/…)"),
    token,
  },
  output: s.object({ branch: s.string() }),
  errors: {
    "unknown-project": unknownProject,
    refused,
    "needs-token": errors["needs-token"],
    "not-empty": s.object(
      { project: s.string() },
      { description: "{project} holds files already: clone into an empty folder" },
    ),
  },
});
/** Fetches the remote's branch (the current one's name by default) and merges it. */
export const Pull = command("pull", {
  title: "Git: Pull",
  description: "Gets the commits of the remote repository and merges them.",
  categories: ["Development"],
  tags: ["git.write.remotes", SENDS_OUT],
  keywords: ["fetch", "update", "download", "github"],
  ...tools,
  input: { project, remote: s.optional(remote), branch: s.optional(branch), token },
  output: s.object({ head: s.optional(s.string()), status: s.string() }),
  errors: {
    ...onRepo,
    "unknown-remote": errors["unknown-remote"],
    "needs-token": errors["needs-token"],
    detached: errors.detached,
    "not-merged": errors["not-merged"],
  },
});

// ---- a project's history as one file, a git bundle: what `git bundle` writes and `git clone` or
// `git fetch` read

const file = s.string({
  minLength: 1,
  description: "The bundle's URI (resource://notes/site.bundle)",
});
const ImportedSchema = s.object({
  /** Branches and tags the project had not. */
  created: s.array(s.string()),
  /** Branches that moved forward to the bundle's commits. */
  updated: s.array(s.string()),
  /** Branches with commits of their own on both sides, by the name the bundle's have here
   * ("bundle/main"): to be merged (`Merge`). The project's stay as they are. */
  diverged: s.array(s.string()),
  /** Branches and tags of the bundle left out, since the project has others in their place. */
  kept: s.array(s.string()),
});
/** What a bundle brought. */
export type Imported = Infer<typeof ImportedSchema>;

/** Writes a project's branches and tags, with their history, as a git bundle. */
export const ExportBundle = command("bundle-export", {
  title: "Git: Export as Bundle",
  description:
    "Writes a project's history, whole or since a commit, as one file: a git bundle, to keep or to take elsewhere.",
  categories: ["Development"],
  tags: ["git.write.remotes"],
  keywords: ["backup", "archive", "save", "download", "version control"],
  ...tools,
  input: {
    project,
    file: s.optional(file),
    since: s.optional(
      described("A commit, tag or branch: only what is new since it (the whole history if none)"),
    ),
    branch: s.optional(branch),
    overwrite: flag("Replace the file if there is one"),
    ask: flag("Ask the person first, on their page, where to write it and what"),
  },
  /** `file`: absent when the person asked chose to write none; `size` in bytes. */
  output: s.object({ file: s.optional(s.string()), size: s.optional(s.number()) }),
  errors: {
    ...onRepo,
    "nothing-to-export": s.object(
      { project: s.string() },
      { description: "{project} has no commit to export" },
    ),
    "file-exists": s.object({ file: s.string() }, { description: "{file} exists already" }),
  },
});
/** Brings the history of a git bundle to a project: an empty folder becomes the repository it was
 * made from, a repository gets the branches, tags and commits it has not. */
export const ImportBundle = command("bundle-import", {
  title: "Git: Import from Bundle",
  description:
    "Brings the branches, tags and commits of a git bundle to a project, or makes an empty project of it.",
  categories: ["Development"],
  tags: ["git.write.remotes"],
  keywords: ["restore", "backup", "archive", "clone", "version control"],
  ...tools,
  input: {
    project: s.optional(project),
    file: s.optional(file),
    ask: flag("Ask the person first, on their page, for what is not given"),
  },
  /** Nothing when the person asked chose not to. */
  output: s.object({ imported: s.optional(ImportedSchema) }),
  errors: {
    "unknown-project": unknownProject,
    refused,
    "no-bundle": s.object({ file: s.string() }, { description: 'No file "{file}"' }),
    "not-a-bundle": s.object({ file: s.string() }, { description: "{file} is not a git bundle" }),
    "missing-base": s.object(
      { project: s.string(), commits: s.string() },
      {
        description:
          "{project} lacks the commits this bundle continues ({commits}): import the earlier bundle first",
      },
    ),
    "holds-files": s.object(
      { project: s.string() },
      { description: "{project} holds files and is no repository: import into an empty folder" },
    ),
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
  categories: ["Development"],
  tags: ["git.read"],
  access: "read",
  input: { project, max },
  output: s.object({ checkpoints: s.array(CheckpointSchema) }),
  errors: { "unknown-project": unknownProject },
});
/** Takes a checkpoint now; `taken` false when nothing changed since the last one (its id). */
export const TakeCheckpoint = command("checkpoint", {
  title: "Git: Take a Checkpoint",
  categories: ["Development"],
  tags: ["git.write.checkpoints"],
  input: { project, message: s.optional(described("What the checkpoint is of")) },
  output: s.object({ id: s.string(), taken: s.boolean() }),
  errors: { "unknown-project": unknownProject },
});
/** Puts the project's files back as a checkpoint holds them; `before` is the checkpoint taken of
 * the state it replaced (restore it to undo). */
export const RestoreCheckpoint = command("checkpoint-restore", {
  title: "Git: Restore a Checkpoint",
  categories: ["Development"],
  tags: ["git.write.checkpoints"],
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
  categories: ["Development"],
  tags: ["git", "development"],
  access: "read",
  input: {
    project: s.optional(project),
    path: s.optional(described("Only the commits that changed this file or folder (all: empty)")),
    panel: flag("In the one Git panel that follows the caller, instead of the project's own view"),
  },
  output: s.object({ surfaceId: s.string() }),
  errors: { "unknown-project": unknownProject, "no-project": errors["no-project"] },
});
