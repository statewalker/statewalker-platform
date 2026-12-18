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

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.file-sync";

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

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const project: JsonSchema = {
  type: "string",
  description: "A project: a mount's name or a folder's URI (resource://notes/shared)",
};

/** Shares a project with a peer (the owner only): its link, holding the grant, given once. */
export const ShareProject = commandToken<
  { project: string; peer: string; mode?: ShareMode },
  { share: Share; link: string }
>(`${ID}/share`, {
  access: "admin",
  input: object(
    {
      project,
      peer: { type: "string", description: "The peer's id on the mesh" },
      mode: { type: "string", enum: ["read", "write"] },
    },
    ["project", "peer"],
  ),
});
/** Ends a share: its grant answers nothing from now on. */
export const Unshare = commandToken<{ id: string }, { shares: Share[] }>(`${ID}/unshare`, {
  access: "admin",
  input: object({ id: { type: "string" } }, ["id"]),
});
/** This host's peer id, the shares and the joined projects (no grant). An agent may read it. */
export const ListSync = commandToken<
  Record<string, never>,
  { self?: string; shares: Share[]; joined: Joined[] }
>(`${ID}/list`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: object({}),
});
/** Joins a share into a folder of this runtime (a new or empty one), and pulls it. */
export const Join = commandToken<{ link: string; project: string }, SyncResult>(`${ID}/join`, {
  input: object(
    {
      link: { type: "string", description: "The share's link (httpeers://…#grant)" },
      project,
    },
    ["link", "project"],
  ),
});
/** Stops syncing a joined project (its files and history stay). */
export const Leave = commandToken<{ project: string }, { joined: Joined[] }>(`${ID}/leave`, {
  input: object({ project }, ["project"]),
});
/** Syncs a joined project: commits its changes, pulls the sharer's, pushes its own. On the
 * sharer's side it commits the project's changes. */
export const Sync = commandToken<{ project: string }, SyncResult>(`${ID}/sync`, {
  input: object({ project }, ["project"]),
});

const serve = (properties: Record<string, JsonSchema> = {}) =>
  object(
    {
      share: { type: "string" },
      method: { type: "string" },
      path: { type: "string" },
      query: { type: "object" },
      headers: { type: "object" },
      body: { type: "string" },
      ...properties,
    },
    ["share", "method", "path"],
  );
/** upload-pack (and its refs) for a share's peer: what a pull reads. */
export const ServeRead = commandToken<ServeRequest, ServeResponse>(`${ID}/serve-read`, {
  access: "read",
  input: serve(),
});
/** receive-pack (and its refs) for a share's peer: what a push writes. */
export const ServeWrite = commandToken<ServeRequest, ServeResponse>(`${ID}/serve-write`, {
  input: serve(),
});

/** Opens the caller's Sync view. */
export const ShowSync = commandToken<Record<string, never>, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
});

export const SYNC_TYPE = `${ID}/sync`;
/** A member's Sync view: theirs alone (`params.user`). */
export const syncView = (user: string) => (user ? `file-sync-${user}` : "file-sync");
