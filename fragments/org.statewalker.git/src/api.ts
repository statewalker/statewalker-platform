// The git fragment's public contract (statewalker/statewalker-root#858, the projects ADR's
// decision 13): a project's history in its own `.git`, read and written as git's own layout on
// webrun-vcs, so the git CLI and GitHub keep working with it. Every command names its project;
// what it reads or writes in `.git` is the caller's to reach there (path rules: agents see no
// `.git` unless the owner grants it).

import { adapterToken, commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.git";

/** A path's state in the working tree against HEAD and the index, as `git status` says it. */
export type FileState =
  | "added"
  | "changed"
  | "modified"
  | "removed"
  | "missing"
  | "untracked"
  | "conflicting";

export interface StatusEntry {
  /** The path in the project, without a leading slash ("src/a.ts"). */
  path: string;
  state: FileState;
}

export interface Status {
  /** The current branch's short name; absent when HEAD is detached. */
  branch?: string;
  /** HEAD's commit; absent before the first commit. */
  head?: string;
  clean: boolean;
  entries: StatusEntry[];
}

export interface CommitInfo {
  id: string;
  message: string;
  author: string;
  email: string;
  /** The author's time (ms). */
  at: number;
  parents: string[];
}

export interface Branches {
  current?: string;
  branches: string[];
}

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const project: JsonSchema = { type: "string", description: "The project's name" };
const path: JsonSchema = { type: "string", description: "A path in the project (src/a.ts)" };
const paths: JsonSchema = { type: "array", items: path, description: "Paths in the project" };
const name: JsonSchema = { type: "string", description: "A branch's short name (main)" };
const tools = { expose: ["agent", "mcp"] as const };

/** Makes the project a repository (`git init`), or reopens the one it is. */
export const Init = commandToken<{ project: string; branch?: string }, { created: boolean }>(
  `${ID}/init`,
  { ...tools, input: object({ project, branch: name }, ["project"]) },
);
export const GetStatus = commandToken<{ project: string }, Status>(`${ID}/status`, {
  access: "read",
  ...tools,
  input: object({ project }, ["project"]),
});
/** The working tree's changes against the index (`staged`: the index's against HEAD), as unified
 * diff text; `path` narrows it to one file. */
export const Diff = commandToken<
  { project: string; path?: string; staged?: boolean },
  { text: string }
>(`${ID}/diff`, {
  access: "read",
  ...tools,
  input: object({ project, path, staged: { type: "boolean" } }, ["project"]),
});
/** Records the changes: with `paths`, those paths; without, every change (`git add -A`). */
export const Commit = commandToken<
  { project: string; message: string; paths?: string[]; author?: string; email?: string },
  { id: string }
>(`${ID}/commit`, {
  ...tools,
  input: object(
    {
      project,
      message: { type: "string", description: "The commit message" },
      paths,
      author: { type: "string", description: "The author's name (the caller's by default)" },
      email: { type: "string", description: "The author's email" },
    },
    ["project", "message"],
  ),
});
export const Log = commandToken<
  { project: string; max?: number; path?: string },
  { commits: CommitInfo[] }
>(`${ID}/log`, {
  access: "read",
  ...tools,
  input: object({ project, max: { type: "number" }, path }, ["project"]),
});
export const ListBranches = commandToken<{ project: string }, Branches>(`${ID}/branches`, {
  access: "read",
  ...tools,
  input: object({ project }, ["project"]),
});
export const CreateBranch = commandToken<
  { project: string; name: string; from?: string },
  { name: string }
>(`${ID}/branch-create`, {
  ...tools,
  input: object({ project, name, from: { type: "string", description: "A commit or branch" } }, [
    "project",
    "name",
  ]),
});
export const DeleteBranch = commandToken<
  { project: string; name: string; force?: boolean },
  { name: string }
>(`${ID}/branch-delete`, {
  ...tools,
  input: object({ project, name, force: { type: "boolean" } }, ["project", "name"]),
});
/** Checks a branch out (`git switch`); `create` makes it first, from HEAD. */
export const Switch = commandToken<
  { project: string; name: string; create?: boolean },
  { branch: string }
>(`${ID}/switch`, {
  ...tools,
  input: object({ project, name, create: { type: "boolean" } }, ["project", "name"]),
});
/** Puts paths back (`git restore`): from the index, or from `source` (a commit or branch);
 * `staged` restores the index instead of the working tree. */
export const Restore = commandToken<
  { project: string; paths: string[]; source?: string; staged?: boolean },
  { paths: string[] }
>(`${ID}/restore`, {
  ...tools,
  input: object({ project, paths, source: { type: "string" }, staged: { type: "boolean" } }, [
    "project",
    "paths",
  ]),
});

// ---- remotes: push and pull over smart HTTP (`https://…`) and HTTPeers (`httpeers://<peer>/…`,
// smart HTTP over the mesh, through the `GitMesh` adapter). A remote's URL is never a path or
// `file://`: the host's own files are no remote.

export interface Remote {
  name: string;
  url: string;
}

/** A credential: a token sent as git hosts take it, or `vault:<key>` (the owner's vault). */
const token: JsonSchema = {
  type: "string",
  description: "A token for the remote (or vault:<key>)",
};
const remote: JsonSchema = { type: "string", description: "A remote's name (origin)" };

export const ListRemotes = commandToken<{ project: string }, { remotes: Remote[] }>(
  `${ID}/remotes`,
  { access: "read", ...tools, input: object({ project }, ["project"]) },
);
export const AddRemote = commandToken<{ project: string; name: string; url: string }, Remote>(
  `${ID}/remote-add`,
  {
    ...tools,
    input: object({ project, name: remote, url: { type: "string" } }, ["project", "name", "url"]),
  },
);
export const RemoveRemote = commandToken<{ project: string; name: string }, { name: string }>(
  `${ID}/remote-remove`,
  { ...tools, input: object({ project, name: remote }, ["project", "name"]) },
);
/** Pushes a branch (the current one by default) to the remote's branch of the same name. */
export const Push = commandToken<
  { project: string; remote?: string; branch?: string; force?: boolean; token?: string },
  { updates: { ref: string; status: string }[] }
>(`${ID}/push`, {
  ...tools,
  input: object({ project, remote, branch: name, force: { type: "boolean" }, token }, ["project"]),
});
/** Fetches the remote's branch (the current one's name by default) and merges it. */
export const Pull = commandToken<
  { project: string; remote?: string; branch?: string; token?: string },
  { head?: string; status: string }
>(`${ID}/pull`, {
  ...tools,
  input: object({ project, remote, branch: name, token }, ["project"]),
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

export interface Checkpoint {
  id: string;
  message: string;
  /** When it was taken (ms). */
  at: number;
}

/** The URI checkpoints' access is decided at, in a project: `resource://<p>/<CHECKPOINTS>`. */
export const CHECKPOINTS = ".statewalker-checkpoints";

export const ListCheckpoints = commandToken<
  { project: string; max?: number },
  { checkpoints: Checkpoint[] }
>(`${ID}/checkpoints`, {
  access: "read",
  input: object({ project, max: { type: "number" } }, ["project"]),
});
/** Takes a checkpoint now; `taken` false when nothing changed since the last one (its id). */
export const TakeCheckpoint = commandToken<
  { project: string; message?: string },
  { id: string; taken: boolean }
>(`${ID}/checkpoint`, {
  input: object({ project, message: { type: "string" } }, ["project"]),
});
/** Puts the project's files back as a checkpoint holds them; `before` is the checkpoint taken of
 * the state it replaced (restore it to undo). */
export const RestoreCheckpoint = commandToken<
  { project: string; id: string },
  { before: string; paths: string[] }
>(`${ID}/checkpoint-restore`, {
  input: object({ project, id: { type: "string" } }, ["project", "id"]),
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
export const ShowHistory = commandToken<{ project?: string }, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
  input: object({ project }),
});
