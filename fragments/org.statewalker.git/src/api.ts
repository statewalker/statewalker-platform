// The git fragment's public contract (statewalker/statewalker-root#858, the projects ADR's
// decision 13): a project's history in its own `.git`, read and written as git's own layout on
// webrun-vcs, so the git CLI and GitHub keep working with it. Every command names its project;
// what it reads or writes in `.git` is the caller's to reach there (path rules: agents see no
// `.git` unless the owner grants it). In the fragment declaration API (ADR
// fragment-declaration-api, statewalker/statewalker-root#1009): each command's title, input,
// output and errors in Valibot, plain JSON Schema at run time.

import { adapterToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "org.statewalker.git";

/** The most commits (or checkpoints) one call lists. */
export const MAX_LOG = 1000;

// ---- the shapes the commands answer

const FileStateSchema = v.picklist([
  "added",
  "changed",
  "modified",
  "removed",
  "missing",
  "untracked",
  "conflicting",
]);
/** A path's state in the working tree against HEAD and the index, as `git status` says it. */
export type FileState = v.InferOutput<typeof FileStateSchema>;

const StatusEntrySchema = v.object({
  /** The path in the project, without a leading slash ("src/a.ts"). */
  path: v.string(),
  state: FileStateSchema,
});
export type StatusEntry = v.InferOutput<typeof StatusEntrySchema>;

const StatusSchema = v.object({
  /** The current branch's short name; absent when HEAD is detached. */
  branch: v.optional(v.string()),
  /** HEAD's commit; absent before the first commit. */
  head: v.optional(v.string()),
  clean: v.boolean(),
  entries: v.array(StatusEntrySchema),
});
export type Status = v.InferOutput<typeof StatusSchema>;

const CommitInfoSchema = v.object({
  id: v.string(),
  message: v.string(),
  author: v.string(),
  email: v.string(),
  /** The author's time (ms). */
  at: v.number(),
  parents: v.array(v.string()),
});
export type CommitInfo = v.InferOutput<typeof CommitInfoSchema>;

const BranchesSchema = v.object({
  current: v.optional(v.string()),
  branches: v.array(v.string()),
});
export type Branches = v.InferOutput<typeof BranchesSchema>;

const RemoteSchema = v.object({ name: v.string(), url: v.string() });
export type Remote = v.InferOutput<typeof RemoteSchema>;

const CheckpointSchema = v.object({
  id: v.string(),
  message: v.string(),
  /** When it was taken (ms). */
  at: v.number(),
});
export type Checkpoint = v.InferOutput<typeof CheckpointSchema>;

// ---- the arguments

const described = (text: string) => v.pipe(v.string(), v.description(text));
const project = v.pipe(
  v.string(),
  v.minLength(1),
  v.description("The project: a mount's name (notes) or a project folder's URI"),
);
const path = v.pipe(v.string(), v.minLength(1), v.description("A path in the project (src/a.ts)"));
const paths = v.pipe(
  v.array(v.pipe(v.string(), v.minLength(1))),
  v.minLength(1),
  v.description("Paths in the project (src/a.ts), at least one"),
);
const branch = v.pipe(v.string(), v.minLength(1), v.description("A branch's short name (main)"));
const flag = (text: string) => v.optional(v.pipe(v.boolean(), v.description(text)));
const max = v.optional(
  v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(MAX_LOG),
    v.description(`How many to list, the newest first (1 to ${MAX_LOG})`),
  ),
);
/** A credential: a token sent as git hosts take it, or `vault:<key>` (the owner's vault). */
const token = v.optional(described("A token for the remote (or vault:<key>)"));
const remote = v.pipe(v.string(), v.minLength(1), v.description("A remote's name (origin)"));

// ---- the errors: each command declares those it may end with (`fail`), its message the
// description (`{field}` from the data), translated as `error.<code>`

const errors = {
  "unknown-project": json(
    v.pipe(v.object({ project: v.string() }), v.description('No project "{project}"')),
  ),
  "not-a-repository": json(
    v.pipe(
      v.object({ project: v.string() }),
      v.description("{project} is not a repository (git init)"),
    ),
  ),
  refused: json(
    v.pipe(
      v.object({ project: v.string(), reason: v.string() }),
      v.description("Git refused it in {project}: {reason}"),
    ),
  ),
  "unknown-remote": json(
    v.pipe(v.object({ remote: v.string() }), v.description('No remote "{remote}"')),
  ),
  detached: json(
    v.pipe(v.object({ project: v.string() }), v.description("HEAD is detached: name the branch")),
  ),
  "push-refused": json(
    v.pipe(v.object({ updates: v.string() }), v.description("The push was refused: {updates}")),
  ),
  "not-merged": json(
    v.pipe(v.object({ status: v.string() }), v.description("The pull did not merge: {status}")),
  ),
  "unknown-checkpoint": json(
    v.pipe(
      v.object({ id: v.string(), project: v.string() }),
      v.description('No checkpoint "{id}" of {project}'),
    ),
  ),
  "no-project": json(v.pipe(v.object({}), v.description("No project to show"))),
};
const { "unknown-project": unknownProject, "not-a-repository": notARepository, refused } = errors;
/** What every command on a project's repository may end with. */
const onRepo = { "unknown-project": unknownProject, "not-a-repository": notARepository, refused };

const tools = { expose: ["agent", "mcp"] as const };

/** Makes the project a repository (`git init`), or reopens the one it is. */
export const Init = commandToken(`${ID}/init`, {
  title: "Git: Init",
  ...tools,
  input: json(v.strictObject({ project, branch: v.optional(branch) })),
  output: json(v.object({ created: v.boolean() })),
  errors: { "unknown-project": unknownProject },
});
export const GetStatus = commandToken(`${ID}/status`, {
  title: "Git: Status",
  access: "read",
  ...tools,
  input: json(v.strictObject({ project })),
  output: json(StatusSchema),
  errors: onRepo,
});
/** The working tree's changes against the index (`staged`: the index's against HEAD), as unified
 * diff text; `path` narrows it to one file. */
export const Diff = commandToken(`${ID}/diff`, {
  title: "Git: Diff",
  access: "read",
  ...tools,
  input: json(
    v.strictObject({
      project,
      path: v.optional(path),
      staged: flag("The index's changes against HEAD instead"),
    }),
  ),
  output: json(v.object({ text: v.string() })),
  errors: onRepo,
});
/** Records the changes: with `paths`, those paths; without, every change (`git add -A`). */
export const Commit = commandToken(`${ID}/commit`, {
  title: "Git: Commit",
  ...tools,
  input: json(
    v.strictObject({
      project,
      message: v.pipe(v.string(), v.regex(/\S/), v.description("The commit message (not empty)")),
      paths: v.optional(
        v.pipe(v.array(v.string()), v.description("Paths in the project (every change if none)")),
      ),
      author: v.optional(described("The author's name (the caller's by default)")),
      email: v.optional(described("The author's email")),
    }),
  ),
  output: json(v.object({ id: v.string() })),
  errors: onRepo,
});
export const Log = commandToken(`${ID}/log`, {
  title: "Git: Log",
  access: "read",
  ...tools,
  input: json(v.strictObject({ project, max, path: v.optional(path) })),
  output: json(v.object({ commits: v.array(CommitInfoSchema) })),
  errors: onRepo,
});
export const ListBranches = commandToken(`${ID}/branches`, {
  title: "Git: Branches",
  access: "read",
  ...tools,
  input: json(v.strictObject({ project })),
  output: json(BranchesSchema),
  errors: onRepo,
});
export const CreateBranch = commandToken(`${ID}/branch-create`, {
  title: "Git: New Branch",
  ...tools,
  input: json(
    v.strictObject({
      project,
      name: branch,
      from: v.optional(described("A commit or branch (HEAD by default)")),
    }),
  ),
  output: json(v.object({ name: v.string() })),
  errors: onRepo,
});
export const DeleteBranch = commandToken(`${ID}/branch-delete`, {
  title: "Git: Delete Branch",
  ...tools,
  input: json(
    v.strictObject({ project, name: branch, force: flag("Delete it even if it is not merged") }),
  ),
  output: json(v.object({ name: v.string() })),
  errors: onRepo,
});
/** Checks a branch out (`git switch`); `create` makes it first, from HEAD. */
export const Switch = commandToken(`${ID}/switch`, {
  title: "Git: Switch Branch",
  ...tools,
  input: json(
    v.strictObject({ project, name: branch, create: flag("Make the branch first, from HEAD") }),
  ),
  output: json(v.object({ branch: v.string() })),
  errors: onRepo,
});
/** Puts paths back (`git restore`): from the index, or from `source` (a commit or branch);
 * `staged` restores the index instead of the working tree. */
export const Restore = commandToken(`${ID}/restore`, {
  title: "Git: Restore",
  ...tools,
  input: json(
    v.strictObject({
      project,
      paths,
      source: v.optional(described("A commit or branch to restore from (the index by default)")),
      staged: flag("Restore the index instead of the working tree"),
    }),
  ),
  output: json(v.object({ paths: v.array(v.string()) })),
  errors: onRepo,
});

// ---- remotes: push and pull over smart HTTP (`https://…`) and HTTPeers (`httpeers://<peer>/…`,
// smart HTTP over the mesh, through the `GitMesh` adapter). A remote's URL is never a path or
// `file://`: the host's own files are no remote.

export const ListRemotes = commandToken(`${ID}/remotes`, {
  title: "Git: Remotes",
  access: "read",
  ...tools,
  input: json(v.strictObject({ project })),
  output: json(v.object({ remotes: v.array(RemoteSchema) })),
  errors: onRepo,
});
export const AddRemote = commandToken(`${ID}/remote-add`, {
  title: "Git: Add Remote",
  ...tools,
  input: json(
    v.strictObject({
      project,
      name: remote,
      url: described("The remote's URL (https://…, httpeers://<peer>/…)"),
    }),
  ),
  output: json(RemoteSchema),
  errors: onRepo,
});
export const RemoveRemote = commandToken(`${ID}/remote-remove`, {
  title: "Git: Remove Remote",
  ...tools,
  input: json(v.strictObject({ project, name: remote })),
  output: json(v.object({ name: v.string() })),
  errors: onRepo,
});
/** Pushes a branch (the current one by default) to the remote's branch of the same name. */
export const Push = commandToken(`${ID}/push`, {
  title: "Git: Push",
  ...tools,
  input: json(
    v.strictObject({
      project,
      remote: v.optional(remote),
      branch: v.optional(branch),
      force: flag("Push even if the remote's branch is not an ancestor"),
      token,
    }),
  ),
  output: json(v.object({ updates: v.array(v.object({ ref: v.string(), status: v.string() })) })),
  errors: {
    ...onRepo,
    "unknown-remote": errors["unknown-remote"],
    detached: errors.detached,
    "push-refused": errors["push-refused"],
  },
});
/** Fetches the remote's branch (the current one's name by default) and merges it. */
export const Pull = commandToken(`${ID}/pull`, {
  title: "Git: Pull",
  ...tools,
  input: json(
    v.strictObject({ project, remote: v.optional(remote), branch: v.optional(branch), token }),
  ),
  output: json(v.object({ head: v.optional(v.string()), status: v.string() })),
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
export const GitMesh = adapterToken<GitMeshApi>(`${ID}/mesh`);

// ---- checkpoints: snapshots of a project taken before an agent runs, in a hidden repository of
// the fragment's instance (never the project's `.git`). Not exposed to agents; their access is
// the caller's at `<project>/.statewalker-checkpoints` (no file there), which the fragment's
// default rule hides from agents, as `.git`.

/** The URI checkpoints' access is decided at, in a project: `resource://<p>/<CHECKPOINTS>`. */
export const CHECKPOINTS = ".statewalker-checkpoints";

export const ListCheckpoints = commandToken(`${ID}/checkpoints`, {
  title: "Git: Checkpoints",
  access: "read",
  input: json(v.strictObject({ project, max })),
  output: json(v.object({ checkpoints: v.array(CheckpointSchema) })),
  errors: { "unknown-project": unknownProject },
});
/** Takes a checkpoint now; `taken` false when nothing changed since the last one (its id). */
export const TakeCheckpoint = commandToken(`${ID}/checkpoint`, {
  title: "Git: Take a Checkpoint",
  input: json(
    v.strictObject({ project, message: v.optional(described("What the checkpoint is of")) }),
  ),
  output: json(v.object({ id: v.string(), taken: v.boolean() })),
  errors: { "unknown-project": unknownProject },
});
/** Puts the project's files back as a checkpoint holds them; `before` is the checkpoint taken of
 * the state it replaced (restore it to undo). */
export const RestoreCheckpoint = commandToken(`${ID}/checkpoint-restore`, {
  title: "Git: Restore a Checkpoint",
  input: json(
    v.strictObject({
      project,
      id: v.pipe(v.string(), v.minLength(1), v.description("The checkpoint's id")),
    }),
  ),
  output: json(v.object({ before: v.string(), paths: v.array(v.string()) })),
  errors: {
    "unknown-project": unknownProject,
    "unknown-checkpoint": errors["unknown-checkpoint"],
  },
});

// ---- the history view: a member's (`params.user`), per project (`params.project`); its data
// is filled as that member (their path rules), by the Show command and by each of its actions.

/** The history view's component (the client half's). */
export const GIT_PANEL = "GitPanel";
export const HISTORY_TYPE = `${ID}/history`;
/** A member's history view of a project; the runtime's own work has its own. */
export const historyView = (user: string, project: string) =>
  `git-${user ? `${encodeURIComponent(user)}-` : ""}${encodeURIComponent(project)}`;
export const HISTORY_VIEW_PREFIX = "git-";

/** Opens the caller's history view of a project (the first project by default). */
export const ShowHistory = commandToken(`${ID}/show`, {
  title: "Git",
  access: "read",
  input: json(v.strictObject({ project: v.optional(project) })),
  output: json(v.object({ surfaceId: v.string() })),
  errors: { "unknown-project": unknownProject, "no-project": errors["no-project"] },
});
