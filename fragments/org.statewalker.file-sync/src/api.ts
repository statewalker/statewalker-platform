// The file-sync fragment's public contract (statewalker/statewalker-root#861; the projects ADR's
// decision 15, step 6): a project (a folder with `.project/manifest.json`, or a mount) shared with
// one peer of an HTTPeers mesh and kept in sync by git, through org.statewalker.git's push and pull
// over `httpeers://` (its `GitMesh`, which this fragment provides).
//
// The sharer's runtime serves the project's repository to that peer alone: the share's link
// carries a grant, the owner's token narrowed to that peer and to the serve commands (read, or
// read and write), and a serve command answers only the grant its share was made with. The joiner
// keeps the grant in this fragment's instance (never in `.project/`, never in a view); its `sync`
// commits its changes, pulls (merges) the sharer's and pushes its own. Shares and joins are the
// runtime's, changed by the owner (share) and its editors (join, sync); none is an agent's.
//
// In the fragment declaration API (ADR fragment-declaration-api, amended 2026-12-21): each
// command's title, input, output and errors in core.sdk's schema API (plain JSON Schema), every
// key built by `declare(ID)`, and the typed change its server part announces when its shares or
// joins change.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.file-sync";
const { command, change, key } = declare(ID);

/** The git remote a joined project syncs with. */
export const REMOTE = "sync";

/** What a share lets its peer do: pull only, or pull and push. */
export type ShareMode = "read" | "write";

/** A project shared with a peer (the sharer's side). No secret: the grant is given once. */
export interface Share {
  id: string;
  /** The project: a mount's name or a project folder's URI (`resource://notes/shared`). */
  project: string;
  peer: string;
  mode: ShareMode;
  /** When it was made (ms). */
  at: number;
}

/** A project joined from a peer's share (the joiner's side), without its grant. */
export interface Joined {
  project: string;
  /** The remote: `httpeers://<peer>/<user>/<runtime>/<share id>`. */
  url: string;
  peer: string;
  at: number;
}

/** The host's place on an HTTPeers mesh, as the host's entry gives it (`./host`'s `joinMesh`):
 * this peer's id and a fetch reaching another peer's platform (system.peers' `peersFetch`: the
 * request's path is the other peer's edge's, `/runtimes/<user>/<name>/…`). */
export interface MeshLink {
  self: string;
  fetch(peer: string, request: Request): Promise<Response>;
}

/** What a sync did. `conflicts`: the paths both sides changed, left with git's markers for a
 * person to resolve (the next sync commits the resolution); nothing was pushed then. */
export interface SyncResult {
  project: string;
  committed: boolean;
  pulled: boolean;
  pushed: boolean;
  head?: string;
  conflicts: string[];
}

/** A request for a share's repository, as the joiner's `GitMesh` sends it over the mesh: smart
 * HTTP's path after the repository (`/info/refs`, `/git-upload-pack`, `/git-receive-pack`), its
 * query, its git headers and its body (base64). */
export interface ServeRequest {
  share: string;
  method: string;
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string;
}

export interface ServeResponse {
  status: number;
  headers: Record<string, string>;
  /** base64 */
  body: string;
}

// ---- the schemas --------------------------------------------------------------------------------

/** A peer's id on the mesh, as a link names it. */
const PEER_ID = /^[A-Za-z0-9._-]+$/;

/** A share's link, `httpeers://<peer>/<user>/<runtime>/<share id>#<grant>` (blanks around it
 * aside): what `parseLink` reads. */
const SHARE_LINK = /^\s*httpeers:\/\/[^/#?]+\/[^/#?]+\/[^/#?]+\/[a-z0-9]+\/?#[^#]*[^#\s]/;

const Project = s.string({
  minLength: 1,
  description: "A project: a mount's name or a folder's URI (resource://notes/shared)",
});
const Peer = s.string({
  pattern: PEER_ID,
  description: "The peer's id on the mesh (letters, digits, '.', '_' and '-')",
});
const Mode = s.enum(["read", "write"]);
const At = s.number({ description: "When it was made (ms)" });
const ShareSchema = s.object({
  id: s.string(),
  project: s.string(),
  peer: s.string(),
  mode: Mode,
  at: At,
});
const JoinedSchema = s.object({
  project: s.string(),
  url: s.string({ description: "The remote: httpeers://<peer>/<user>/<runtime>/<share>" }),
  peer: s.string(),
  at: At,
});
const SyncResultSchema = s.object({
  project: s.string(),
  committed: s.boolean(),
  pulled: s.boolean(),
  pushed: s.boolean(),
  head: s.optional(s.string()),
  conflicts: s.array(s.string(), {
    description: "The paths both sides changed, left with git's markers",
  }),
});
const Strings = s.record(s.string());

/** The error of a command that needs the mesh, on a host that joined none. */
const noMesh = s.object(
  {},
  { description: "This host is on no mesh: its host entry joins one (./host)" },
);
/** A pull that failed (no conflict: the sharer refused it, or it could not be reached). */
const pullFailed = s.object(
  { project: s.string(), reason: s.string() },
  { description: "The pull of {project} failed: {reason}" },
);
const projectError = (message: string) =>
  s.object({ project: s.string() }, { description: message });
/** A project no mount or folder of this runtime names (org.statewalker.git's error, kept). */
const unknownProject = projectError('No project "{project}"');

/** Shares a project with a peer (the owner only): its link, holding the grant, given once. An
 * agent, or a folder that is not wholly the owner's to send, is refused (403), not a failure. */
export const ShareProject = command("share", {
  title: "File sync: Share",
  categories: ["Sharing"],
  tags: ["sync.share"],
  access: "admin",
  input: {
    project: Project,
    peer: Peer,
    mode: s.optional(
      s.describe(Mode, "read: the peer pulls only; write (the default): and pushes"),
    ),
  },
  output: s.object({
    share: ShareSchema,
    link: s.string({ description: "The share's link, holding its grant: given once" }),
  }),
  errors: { "no-mesh": noMesh, "unknown-project": unknownProject },
});

/** Ends a share: its grant answers nothing from now on. */
export const Unshare = command("unshare", {
  title: "File sync: Unshare",
  categories: ["Sharing"],
  tags: ["sync.share"],
  access: "admin",
  input: {
    id: s.string({ description: "The share's id" }),
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({ shares: s.array(ShareSchema) }),
  errors: {
    "not-found": s.object({ id: s.string() }, { description: 'No share "{id}"' }),
  },
});

/** This host's peer id, the shares and the joined projects (no grant). An agent may read it. */
export const ListSync = command("list", {
  title: "File sync: List",
  description: "Lists the folders shared with other computers, and the shared ones joined here.",
  categories: ["Sharing"],
  tags: ["sync.read"],
  keywords: ["share", "peers", "computers", "synchronize"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {},
  output: s.object({
    self: s.optional(s.string({ description: "This host's peer id on the mesh" })),
    shares: s.array(ShareSchema),
    joined: s.array(JoinedSchema),
  }),
});

/** Joins a share into a folder of this runtime (a new or empty one), and pulls it. */
export const Join = command("join", {
  title: "File sync: Join",
  categories: ["Sharing"],
  tags: ["sync.manage"],
  input: {
    link: s.string({ pattern: SHARE_LINK, description: "The share's link (httpeers://…#grant)" }),
    project: Project,
  },
  output: SyncResultSchema,
  errors: {
    "no-mesh": noMesh,
    "unknown-project": unknownProject,
    "joined-already": projectError("{project} is joined already"),
    "not-empty": projectError("{project} is not an empty folder"),
    "pull-failed": pullFailed,
  },
});

/** Stops syncing a joined project (its files and history stay). */
export const Leave = command("leave", {
  title: "File sync: Leave",
  categories: ["Sharing"],
  tags: ["sync.manage"],
  input: {
    project: Project,
    confirm: s.optional(s.boolean({ description: "false: without asking the person" })),
  },
  output: s.object({ joined: s.array(JoinedSchema) }),
  errors: { "not-joined": projectError("{project} is not joined") },
});

/** Syncs a joined project: commits its changes, pulls the sharer's, pushes its own. On the
 * sharer's side it commits the project's changes. */
export const Sync = command("sync", {
  title: "File sync: Sync",
  categories: ["Sharing"],
  tags: ["sync.share"],
  input: { project: Project },
  output: SyncResultSchema,
  errors: {
    "not-synced": projectError("{project} is neither shared nor joined"),
    "pull-failed": pullFailed,
    "push-refused": s.object(
      { project: s.string(), reason: s.string() },
      { description: "The push was refused: {reason}" },
    ),
  },
});

const Serve = {
  share: s.string({ description: "The share's id" }),
  method: s.string({ description: "The smart-HTTP request's method" }),
  path: s.string({
    description: "The path after the repository: /info/refs, /git-upload-pack or /git-receive-pack",
  }),
  query: s.optional(s.describe(Strings, "The request's query (service on /info/refs)")),
  headers: s.optional(s.describe(Strings, "The request's git headers")),
  body: s.optional(s.string({ description: "The request's body (base64)" })),
};
const Served = s.object({
  status: s.number(),
  headers: Strings,
  body: s.string({ description: "The response's body (base64)" }),
});

/** upload-pack (and its refs) for a share's peer: what a pull reads. Anyone but the share's
 * grant, or a request a share does not answer, is refused (404, 403), not a failure. */
export const ServeRead = command("serve-read", {
  title: "File sync: Serve a pull",
  categories: ["Sharing"],
  tags: ["sync.share"],
  access: "read",
  input: Serve,
  output: Served,
});
/** receive-pack (and its refs) for a share's peer: what a push writes. */
export const ServeWrite = command("serve-write", {
  title: "File sync: Serve a push",
  categories: ["Sharing"],
  tags: ["sync.share"],
  input: Serve,
  output: Served,
});

/** Opens the caller's Sync view. */
export const ShowSync = command("show", {
  title: "Sync with Another Server",
  categories: ["Sharing"],
  tags: ["sync", "sharing"],
  access: "read",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The Sync view's id" }) }),
});

/** The shares or the joins changed: the Sync views reload. */
export const SyncChanged = change("changed");

export const SYNC_TYPE = key("sync");
/** A member's Sync view: theirs alone (`params.user`). */
export const syncView = (user: string) => (user ? `file-sync-${user}` : "file-sync");

// the hand-written types are the schemas' (other fragments import them)
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <_ extends true>() => {};
same<Same<Infer<typeof ShareSchema>, Share>>();
same<Same<Infer<typeof JoinedSchema>, Joined>>();
same<Same<Infer<typeof SyncResultSchema>, SyncResult>>();
same<Same<Infer<typeof Served>, ServeResponse>>();
