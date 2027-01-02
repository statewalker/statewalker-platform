// PROTOTYPE: what every app runtime provides to every fragment, as tokens (cells/runtime-cell.ts
// registers the providers). Fragments import these, never the runtime itself.

import type { UploadedArchive } from "./archive.js";
import type { CommandScope } from "./fragment.js";
import type { FragmentManifest } from "./manifest.js";
import type { Command } from "./registry.js";
import type { FilesSpec, ProjectData } from "./storage.js";
import { adapterToken, type CommandAccess, type CommandToken, changeToken } from "./tokens.js";
import type { SlotTarget, View, ViewRef, ViewState, ViewTarget } from "./views.js";
import type { MountDeclaration, MountPatch } from "./workspace.js";

/** Where a setting may be set: the user's profile (every runtime of theirs), this runtime's
 * workspace, one mount, or one project (its manifest's `settings`, edited as a file, or its
 * declaration's). */
export type SettingScope = "user" | "workspace" | "mount" | "project";

/** How the key of a workspace setting starts, after its fragment's id, that holds something of each
 * member (`<fragment id>/members.<name>`): the runtime's export, which names nobody, leaves it out. */
export const OF_MEMBERS = "members.";

/** Who a write of the owner's profile is for: the caller's token (`CommandScope.caller`),
 * server-side only. Without it, such a write is refused. */
export interface CallerOptions {
  caller?: string;
}

export interface SettingsApi {
  /** The value and the scope it came from: project, workspace, profile, application, feature,
   * fragment. */
  resolve(key: string): Promise<{ value: unknown; from: string }>;
  get(key: string): Promise<unknown>;
  /** Sets the value in `scope` (this adapter's level by default); `undefined` or `null` removes it
   * there (it goes back to the next scope's). The `user` scope writes the runtime owner's profile:
   * only under that owner's token, `caller` (the command's `scope.caller`); refused otherwise. */
  set(key: string, value: unknown, scope?: SettingScope, options?: CallerOptions): Promise<void>;
  /** The value of every scope that has one (the fragment's default as `default`). */
  inspect(
    key: string,
  ): Promise<Partial<Record<SettingScope | "application" | "feature" | "default", unknown>>>;
}

/** A vault's header, kept in the profile: the data key, wrapped by the password key. */
export interface VaultHeader {
  salt: string;
  iv: string;
  wrapped: string;
}

/** A value sealed with the vault's data key. */
export interface Sealed {
  iv: string;
  data: string;
}

/** What a runtime asks the client holding the vault: seal a value (creating the vault if the
 * profile has none: the answer then carries its header), or unseal one. `by`: the title of the
 * fragment whose secret it is, for the person asked for the password. */
export type VaultRequest = { by?: string } & (
  | { op: "seal"; header?: VaultHeader; value: unknown }
  | { op: "unseal"; header: VaultHeader; sealed: Sealed }
);
export type VaultAnswer = { header?: VaultHeader; sealed: Sealed } | { value: unknown };

/** The user's vault. The profile stores it sealed; only a client holding the password (a page)
 * seals and unseals, on the runtime's request over the page's connection. A secret unsealed for
 * this runtime stays in its memory until it sleeps. */
export interface VaultApi {
  keys(): Promise<string[]>;
  /** A sealed value: only the client (the vault's password holder) opens it. */
  sealed(key: string): Promise<unknown>;
  /** Seals `value` (asking the page, which may ask for the password) and stores it in the
   * profile; returns its reference, `vault:<key>`, to keep in its place. The vault is the
   * owner's profile: only under the owner's token, `caller`. */
  put(key: string, value: string, options?: CallerOptions): Promise<string>;
  /** `value` with each `vault:<key>` string in it replaced by the secret. Throws "The vault is
   * locked: …" when no page can unseal it. */
  fill<T>(value: T): Promise<T>;
  /** Only under the owner's token, `caller`, as `put`. */
  remove(key: string, options?: CallerOptions): Promise<void>;
}

/** A reference to a vault entry, kept where the secret would be. */
export const vaultRef = (key: string) => `vault:${key}`;
export const isVaultRef = (value: unknown): value is string =>
  typeof value === "string" && value.startsWith("vault:");

/** Settings by scope, at workspace and project level. Keys are "<fragment-id>/<key>". */
export const Settings = adapterToken<SettingsApi>("runtime/settings");
/** A setting was set, by its full key (never its value). Every open view reloads by itself then: it
 * is for what keeps something made with a setting, which must be made anew. */
export const SettingChanged = changeToken<{ key: string }>("runtime/setting-changed");
export const Vault = adapterToken<VaultApi>("runtime/vault");

/** A resource's bytes, as the runtime serves them to its clients (the content route,
 * src/hosts/edge.ts): what a client half reads and uploads. The fragment that stores resources
 * provides it (the files fragment). */
export interface ContentApi {
  bytes(): Promise<Uint8Array | undefined>;
  write(bytes: Uint8Array): Promise<void>;
  /** `length` bytes from `start`, fewer at the end, and the size of all of them, without reading the
   * rest; undefined when it has none. Optional: without it, the runtime cuts them out of `bytes`. */
  range?(start: number, length: number): Promise<ContentRange | undefined>;
}
/** A part of a resource's bytes, and the size of the whole. */
export interface ContentRange {
  bytes: Uint8Array;
  size: number;
}
export const Content = adapterToken<ContentApi>("runtime/content");

/** The texts of the interface language, as a declaration's `ctx.t` reads them (`Ctx`): the
 * runtime's, provided by its l10n fragment (system.l10n). */
export interface TextsApi {
  /** The texts of `namespace` (a fragment id): `key`'s text, `english` without one, `{name}`
   * filled from `params`. */
  translator(
    namespace: string,
  ): Promise<(key: string, english: string, params?: Readonly<Record<string, unknown>>) => string>;
}

export const Texts = adapterToken<TextsApi>("runtime/texts");

/** Where a call shows its result, what it is embedded in, and whether a tool call runs it. */
export interface CallPlace {
  /** An agent's tool call runs it (`CommandScope.tool`), and every command it runs in its turn. */
  tool?: true;
  target?: ViewTarget;
  /** The calls this one is embedded in: the runtime's own record, which stops a view from being
   * shown inside itself. Fragments pass it on, never make one. */
  within?: unknown;
  /** The command that opens the view: a page shows it in the application's place that names it
   * (`Application.places`). */
  by?: string;
}

/** The place of a call the hub admitted (`ViewsApi.admit`). */
export interface AdmittedPlace extends CallPlace {
  /** Told what the call answered: its command's result view shows it there (`resultView`), or a
   * plain table, unless the call opened a view itself. */
  show?(result: unknown): Promise<unknown>;
  /** Told once the call ended, done or failed: what its views take the place of goes now. */
  end?(): void;
}

/** The runtime's view hub, as fragments reach it: publish a view object (every subscriber
 * connection gets its surface), reload or close one. */
export interface ViewsApi {
  /** Publishes the object (loading it), or finds it open; returns its id (= its surface id).
   * `ctx.get(Views).open(ref)` opens it at the call's target (`CommandScope.target`): in a slot, as
   * a copy of its own, whose id is the one returned; what the call then does by the `ref`'s id is
   * done to that copy. What outlives the call (a subscription) uses `workspace.require(Views)`. */
  open(ref: ViewRef, at?: CallPlace): Promise<string>;
  /** A command answered that it shows the view `id`, whoever opened it (`CallPlace.by`). */
  shown?(id: string, command: string): void;
  /** Checks a call that asks for a target before it runs: where it shows its result, or undefined
   * when it is not to run (it would show a view inside itself, or too many), a link standing in
   * its place. `at` is the place of the call that runs it. The runtime's `run` calls it. Absent
   * where no hub keeps slots. */
  admit?(
    target: ViewTarget,
    call: { command: string; args: unknown; caller?: string },
    at?: CallPlace,
  ): Promise<AdmittedPlace | undefined>;
  /** Shows at `target` what `call`, run before, answered (a tool's call in a chat), without running
   * it again: by its command's result view (`resultView`), or as a plain table. To `caller` alone.
   * Returns the view's id; undefined when it is not shown: the target is not there, the command is
   * unknown, or its answer is not what it answers now. A link says so where there is no room.
   * Absent where no hub keeps slots. */
  show?(
    call: { command: string; args: unknown; result: unknown; caller?: string },
    target: ViewTarget,
    at?: CallPlace,
  ): Promise<string | undefined>;
  /** Shows in a slot what the slot's own call gives (`ViewSlot.call`), as `caller`: the page asks
   * for it where it draws the slot. Only a command that reads and is declared to be embedded
   * (`embed`) is run, one of `embed: "once-asked"` only with `go`, once the reader asked; a line in
   * the slot says what is not shown. What is there already stays, unless with `go`. False when there is no such slot, or it
   * names no call. Absent where no hub keeps slots. */
  fill?(target: SlotTarget, o: { caller?: string; go?: boolean }): Promise<boolean>;
  /** Reloads it, and its copies in slots. */
  reload(id: string): Promise<void>;
  close(id: string): void;
  /** The ids of the open objects. */
  list(): Promise<string[]>;
  /** The resource `from` moved to `to`, or is gone (no `to`), with all that is under it. Its editors
   * that are not open again yet since the runtime started, and unsaved typing in those that could
   * not open (`list` leaves them out: their storage is slow, locked, or away), go with it. */
  moveUnsaved?(from: string, to?: string): Promise<void>;
  /** An open object's current values, or undefined. */
  get(id: string): Promise<View | undefined>;
  /** Writes fields of an open object (as the app; with `copies`, of its copies in slots too, those
   * with its params, or all while it is not open itself), then reloads it. Does not wait for the
   * reload: an action of that object may be running (and waiting on this). */
  update(
    id: string,
    fields: Record<string, unknown>,
    options?: { copies?: boolean },
  ): Promise<void>;
  /** How many subscriber connections the hub serves now (pages, agents): none, and nobody can
   * answer a dialog. With `user`: those that see a view of that member's (`params.user`):
   * their own, a reader's too, and the runtime's in-process ones (statewalker-platform#328). */
  connections(user?: string): number;
  /** The members the hub serves now (its live connections served as a user, those that only
   * read included), each with whether they may see a URI under every token their connections
   * hold (the narrowest wins; a member with no token that holds sees nothing): what a fragment
   * checks before it sends a member something of their own, a notification say
   * (statewalker-platform#415). Their tokens stay in the runtime. Absent where no hub serves
   * members. */
  members?(): { user: string; sees(uri: string): boolean }[];
  /** Whether a page of `user`'s (`CommandScope.page`) is connected now. Absent where no hub
   * serves pages. */
  serves?(page: string, user?: string): boolean;
  /** Keeps what a page tells of a view it draws (`ViewState`), as `caller`'s own: every page of
   * theirs that draws the view later starts from it. An empty state is forgotten. False when it is
   * too long to keep. Absent where no hub serves pages. */
  keepState?(
    view: string,
    state: ViewState,
    o: { caller?: string; page?: string },
  ): Promise<boolean>;
  /** Shows `caller`'s pages the states kept for them; returns the ids of the view objects that hold
   * them (`viewStateId`). Absent where no hub serves pages. */
  openStates?(o: { caller?: string }): Promise<string[]>;
  /** The view `from` is `to` from now on (its file was moved): the states kept of it follow. Absent
   * where no hub serves pages. */
  moveStates?(from: string, to: string): Promise<void>;
}

export const Views = adapterToken<ViewsApi>("runtime/views");

/** The runtime's own methods a command may call (its `scope.runtime`). */
export interface RuntimeApi {
  /** Mounts a storage. One outside this runtime (any backend but `sqlite`) is the user's: stored
   * in their profile, it appears in every runtime of theirs, so adding, changing or removing it
   * needs the owner's token, `caller` (a command's `scope.runtime` passes its own caller:
   * `withCaller`). */
  addMount(declaration: MountDeclaration, options?: CallerOptions): Promise<void>;
  /** Takes a mount out of the workspace (its files stay where they are). */
  removeMount(name: string, options?: CallerOptions): Promise<void>;
  /** Renames a mount for people, moves it (`resource://<mountPoint>/…`), or changes its storage's
   * parameters (`files`: one outside this runtime stays outside it and needs the owner's token, one
   * of this runtime stays its own). */
  updateMount(name: string, patch: MountPatch, options?: CallerOptions): Promise<void>;
  /** The names no new mount may take: this runtime's mounts', and those of all the mounts in the
   * owner's profile, one this runtime does not show included. */
  mountNames(): Promise<string[]>;
  /** @deprecated `addMount`. Removed after the next release (statewalker-root#857). */
  addProject(declaration: MountDeclaration, options?: CallerOptions): Promise<void>;
  /** @deprecated `removeMount`. Removed after the next release. */
  removeProject(name: string, options?: CallerOptions): Promise<void>;
  /** @deprecated `updateMount`. Removed after the next release. */
  updateProject(name: string, patch: MountPatch, options?: CallerOptions): Promise<void>;
  run<A, R>(command: CommandToken<A, R>, args: A): Promise<R>;
  /** Runs it with a target for what it shows (`CommandScope.target`). Undefined when it was not
   * run: the slot shows a link instead (`ViewsApi.admit`). */
  run<A, R>(
    command: CommandToken<A, R>,
    args: A,
    options: { target?: ViewTarget },
  ): Promise<R | undefined>;
  /** The names of the files backends this host registered (storage/files-backends.ts). */
  backends(): string[];
  /** Who the caller is on this runtime: its user and level (the owner "admin", a member the
   * level the access list gives). Throws a 401 without a caller (none, or an ambiguous one: a
   * view connection id holding different tokens) or for a token that does not hold, and a 403
   * for a user who is not a member. Never falls back to the owner. */
  principal(options?: CallerOptions): Principal;
  /** A member as this runtime knows them now, when no call of theirs runs (a view of theirs
   * loading, or reloaded after someone else's act; statewalker/statewalker-root#787): their level
   * from the owner and the access list as it stands, through their own grant or a team's (the
   * teams the latest token of theirs this runtime verified named; none while it has seen no
   * token of theirs). Throws a 403 for a user who is not a member. Never their agent: an agent
   * acts only through a call. */
  member(user: string): Principal;
  /** Asks the owner to install fragments this runtime lacks (a project's nature or manifest wants
   * them, ADR projects-natures-builders-and-history 10): each is recorded as a proposal, with its
   * reason, until the owner installs it (`install`) or blocks it (`consent`). Nothing is installed
   * here. Ids the catalog does not have, those installed and those blocked are skipped; returns
   * the ids proposed now. */
  proposeInstall(ids: string[], options?: CallerOptions & { reason?: string }): Promise<string[]>;
}

/** A fragment someone asked the owner to install (`RuntimeApi.proposeInstall`): why, by whom
 * (the caller's user; none for the runtime's own work), and when (ms). */
export interface InstallProposal {
  id: string;
  reasons: string[];
  by?: string;
  at: number;
}

/** A caller as a runtime knows it: the token's user, the teams it names (with the key the user
 * signed in with, `key:<public key>`), and its level on the
 * runtime (owner "admin", editor "write", viewer "read"). */
export interface Principal {
  user: string;
  teams?: string[];
  level: CommandAccess;
  /** The agent acting for the user, when the caller's token was narrowed for one. */
  agent?: string;
}

/** What a principal may do at a URI: `hidden`, or a level (path rules narrow the level). */
export type ResourceAccess = "hidden" | CommandAccess;

/** Who wrote something: a member, and the agent that did it for them, if one did. */
export interface Writer {
  user: string;
  agent?: string;
}

/** The runtime's access list and path rules, for fragments acting for a caller. Enforcement is
 * the runtime's (at its entry, over every reply and view frame); this is for code that walks
 * storages for a caller (a recursive copy, a search), so that hidden paths are never read and
 * read-only ones never written. */
export interface AccessApi {
  /** The caller's rules compiled once: what they may do at a URI (a view URI is its resource's).
   * Throws a 401 without a caller, a 403 for one who is not a member. With `defaults: false`, by
   * the owner's rules alone, without the fragments' default ones: for the fragment whose default
   * hides something, to tell by its own commands a part of what the owner has not hidden. The
   * defaults hold all the same for an agent held to chosen files, not for one that reaches all but
   * some. */
  of(options: CallerOptions & { defaults?: false }): (uri: string) => ResourceAccess;
  /** A member's rules as `of` compiles a caller's, for the member `RuntimeApi.member` gives
   * (their level and teams now): what code acting for a member without their call (a view of
   * theirs loading) may show them. Throws a 403 for one who is not a member. Absent where no
   * runtime checks: everything at the member's level. */
  ofMember?(user: string): (uri: string) => ResourceAccess;
  /** The caller's user and level, for code that keeps something of each member (an adapter made for
   * its caller). Undefined for one who is no member (any more). Absent where no runtime checks. */
  who?(options: CallerOptions): { user: string; level: CommandAccess } | undefined;
  /** Throws unless the caller may `need` at `uri`: a 404 where it is hidden (as if missing), a 403
   * where it is read-only and `need` is "write". Without a caller (the runtime's own work), passes.
   * For code that writes a resource's content itself (a save) rather than through a storage the
   * runtime guards. */
  assert(uri: string, need: "read" | "write", options: CallerOptions): void;
  /** Whoever was last let write `uri` (by `assert`, or by a page that writes its content), once: whom
   * the change told next is by. Undefined for the runtime's own work, and where no runtime checks. */
  writer?(uri: string): Writer | undefined;
  /** Whether whoever may read something under `to` may read `from` too, for every member and
   * agent under the runtime's path rules (core.sdk/access `covers`, conservative): what the runtime's
   * own work may copy from `from` into `to` (a build's output, statewalker/statewalker-root#859)
   * without showing it to more people. Absent where no runtime checks: everything is covered. */
  covers?(from: string, to: string): boolean;
  /** Whether a path rule hides `uri` from some member or agent who may see `folder`, which holds
   * it or gets a copy of it: what work of the runtime's shows to whoever sees the folder is not to be read there.
   * Unlike `covers`, a rule on another part of the folder does not count. Absent where no runtime
   * checks: nothing is hidden. */
  hides?(uri: string, folder: string): boolean;
  /** A command run in process for a caller (`withCaller`: a command running another, a view's
   * action, an agent's tool call), checked as the runtime's entry checks a call
   * (statewalker-platform#345): the caller's token authorized for the command (their level, a
   * narrowed token's own checks: 401 or 403), every URI the arguments name readable (404), then
   * `go`, its reply without what the caller may not read. Absent where no runtime checks. */
  run?<R>(
    command: { id: string; access?: CommandAccess; expose?: readonly string[] },
    args: unknown,
    options: CallerOptions,
    go: () => Promise<R>,
  ): Promise<R>;
}

export const Access = adapterToken<AccessApi>("runtime/access");

/** A name of the runtime's access list, or its owner: a user, a team or a person's key
 * (`key:<public key>`; the list does not tell them apart), and its level. */
export interface MemberGrant {
  name: string;
  level: CommandAccess;
  /** The runtime's owner: "admin" whatever the access list says, and never taken off it. */
  owner?: true;
}

/** What became of an invite: `waiting` until its person answers, it is cancelled, or it ends. */
export type InviteState = "waiting" | "accepted" | "declined" | "expired" | "cancelled";

/** An invite made in this runtime, as it keeps it: never the link, which opens the name. */
export interface InviteRecord {
  id: string;
  /** The name it gives on the host. */
  name: string;
  /** The level its person gets here. */
  level: CommandAccess;
  /** Who made it. */
  by: string;
  /** When it ends (ms since the epoch). */
  expires: number;
  state: InviteState;
  /** What happened to it, oldest first (`at`: ms since the epoch). */
  events: { kind: "created" | Exclude<InviteState, "waiting">; at: number; by?: string }[];
}

/** Who may use this runtime, for the commands and views that show and change it (system.members).
 * A change is checked as the runtime's own `share`: an admin's token, never an agent's. */
export interface MembersApi {
  /** The owner, then the access list by name. With a caller: a 401 or 403 unless a member. */
  list(options?: CallerOptions): MemberGrant[];
  /** Gives `name` (a person, a team, or a person's key) a level, or changes it. Refused (401, 403)
   * without an admin's own token, and (404) for a name nobody has on a host whose people sign in
   * with keys. */
  set(name: string, level: CommandAccess, options: CallerOptions): Promise<void>;
  /** Takes access back, and closes the connections it held. Refused as `set`. */
  remove(name: string, options: CallerOptions): Promise<void>;
  /** The caller gives up their own access, and the connections it held close. Refused (403) to the
   * owner, to an agent, and to somebody who is here through a team. */
  leave(options: CallerOptions): Promise<void>;
  /** The invites made here, the latest first. With a caller: a 401 or 403 unless an owner. They are made on the
   * host, for a person's own page (`POST /auth/invite`), never for a runtime's code. */
  invites(options?: CallerOptions): InviteRecord[];
  /** Ends an invite nobody answered yet: its link opens nothing any more. Refused as `set`. */
  cancelInvite(id: string, options: CallerOptions): Promise<void>;
  /** Hears the access list or an invite change, however it was changed, and members' pages connect or leave
   * (`ViewsApi.members`), while the runtime is awake; returns what stops it. */
  onChange(listener: () => void): () => void;
}

export const Members = adapterToken<MembersApi>("runtime/members");

/** Where an installed release was read: its repository, the commit its tag named, and the SHA-256
 * of its `fragment.json`. */
export interface ReleaseOrigin {
  repository: string;
  commit: string;
  manifest: string;
  /** A development build. The owner who installs one runs each new build of that repository, as it
   * is made, until they install a release or remove the fragment. */
  development?: boolean;
}

/** A release as this runtime has it: its archive in the host's store. */
export interface InstalledArchive {
  version: string;
  archive: string;
  /** Absent for one its owner uploaded. */
  origin?: ReleaseOrigin;
  /** Absent for an archive built before manifests had a version. */
  manifest?: FragmentManifest;
  /** It came along with one that needs it: it leaves with the last that does. */
  brought?: boolean;
}

/** A fragment this runtime runs, or could: one of the host's own, or an installed one. */
export interface HostFragment {
  id: string;
  title: string;
  /** Unknown for one of the host's own that says none. */
  version?: string;
  /** Whether the runtime has it now. */
  present: boolean;
  /** Its release, when it is not one of the host's own. */
  installed?: InstalledArchive & {
    /** What it was before its last update: what a rollback goes back to. */
    previous?: InstalledArchive;
  };
}

/** A release to install: its archive, or one the runtime has (`HostFragment.installed.previous`). */
export interface ReleaseToInstall {
  archive: UploadedArchive | { id: string; hash: string };
  origin?: ReleaseOrigin;
  /** Nobody asked for it: another of the releases needs it. For one that is here already, what it
   * was stays. */
  brought?: boolean;
}

/** The fragments of this runtime, for the commands that show and change them (system.fragments).
 * A change needs the token of the runtime's owner: the owning person, or somebody of the owning
 * team; never an agent's. */
/** Whether a host runs fragments that it was not built with: `off` until the operator of the server
 * turns it on, `none` where it can load no code. */
export type InstallsHere = "on" | "off" | "none";

export interface FragmentsApi {
  /** The platform's version. */
  readonly platform: string;
  readonly installs: InstallsHere;
  /** Throws unless the caller is the owner, with their own token: who may make the changes below,
   * and set what they depend on (where fragments come from). */
  checkOwner(options?: CallerOptions): void;
  /** The host's own fragments and the installed ones, by id. */
  list(options?: CallerOptions): Promise<HostFragment[]>;
  /** Why the last change did not apply, until the next one: a view's action that asks for a change
   * is over when its code starts. */
  failed(options?: CallerOptions): string | undefined;
  /** The ids the owner blocked. */
  blocked(options?: CallerOptions): string[];
  /** Installs, updates or takes back exactly these releases, as one change: all of them or none.
   * Refused for a fragment of the host's own, a blocked one, and code that cannot read the data a
   * later version wrote. The code of the new set runs once the call that asked returns, which fails
   * when that code does not fit (`failed` in a view's action, whose page connects again). */
  /** Without a caller: a new development build in place of one from the same repository, which gets
   * nothing more from the host than that has. */
  install(releases: ReleaseToInstall[], options?: CallerOptions): Promise<string[]>;
  /** What `remove` takes away: `id`, and what came along with it that no other fragment needs. */
  leaving(id: string, options?: CallerOptions): Promise<string[]>;
  /** Removes `leaving(id)`. Refused while another fragment requires `id`. The data stays unless
   * `deleteData`. */
  remove(id: string, options: CallerOptions & { deleteData?: boolean }): Promise<string[]>;
  /** A blocked fragment is removed, and refused from then on. */
  block(id: string, blocked: boolean, options: CallerOptions): Promise<void>;
}

export const Fragments = adapterToken<FragmentsApi>("runtime/fragments");

/** What an agent's call of a command passes before it runs (ADR agent-and-ui-protocols 9,
 * commands-exposures-and-agents 6): the runtime runs it for every MCP tool call, the agents'
 * exposure, with the call's scope (its caller, and `ask` when the client answers in band). It
 * throws to refuse (the reason reaches the agent), and may ask the caller's person first (an
 * approval under Ask). A fragment provides it at the workspace level (the assistant: the user's
 * Allow/Ask/Block policy); without one, the call runs. What `pass` answers, if anything, is called
 * once the call ended, done or failed: what the gate does around an agent's calls (what it changed
 * can be taken back). `client` is what the agent's program calls itself (MCP's `clientInfo`): a name
 * to show a person, never one to trust. */
export interface AgentGateApi {
  pass(
    scope: CommandScope,
    command: { id: string; access: CommandAccess },
    args: unknown,
    client?: string,
    // biome-ignore lint/suspicious/noConfusingVoidType: a gate that only refuses answers nothing
  ): Promise<void | (() => void)>;
  /** What an agent is told of the runtime before its first call, as the scope's caller may read it:
   * an MCP client gets it with the server's name (`server/discover`). */
  instructions?(scope: CommandScope, choice?: ToolsChoice): Promise<string>;
  /** Which of `commands`, those exposed to "mcp", an MCP client is given as tools of their own
   * (`given`, by id): the others it runs through the tool `run_command`, whose description is `run`.
   * Undefined: it is given them all. `choice` is the client's own, if it made one. */
  tools?(
    scope: CommandScope,
    commands: readonly Command[],
    choice?: ToolsChoice,
  ): Promise<{ given: readonly string[]; run: string } | undefined>;
}
/** What an MCP client's tool list holds: a few tools and those that find and run the others, or every
 * command. A client chooses it in the address (`/mcp?tools=all`). */
export type ToolsChoice = "find" | "all";

export const AgentGate = adapterToken<AgentGateApi>("runtime/agent-gate");

/** Storages a page holds (its browser's OPFS, folders picked there), served to this runtime over
 * the page's storage connection (src/storage/page-files.ts): a project with the backend
 * "page-opfs" or "page-local" calls its FilesApi through it. */
export interface PageFilesApi {
  /** A webrun-files-rpc call on the storage `spec`, or `REOPEN_STORAGE`. */
  call(spec: FilesSpec, method: string, args: unknown[]): Promise<unknown>;
}
/** The call that makes the page open a storage it holds anew (`ServerContext.reopen`'s twin). */
export const REOPEN_STORAGE = "reopen";

export const PageFiles = adapterToken<PageFilesApi>("runtime/page-files");

/** A command that failed for a reason its declaration does not foresee. */
export interface FailedCommand {
  id: string;
  /** The command, and its title. */
  command: string;
  title: string;
  /** What its caller was answered. */
  message: string;
  /** When (ms since the epoch). */
  at: number;
}

/** The commands that members ran and that failed lately (`internal`, `storage-refused`), kept in
 * memory until they are cleared or the runtime restarts. An agent's are not among them: it is told. */
export interface FailedCommandsApi {
  /** The caller's own, the newest first. */
  list(options: { caller?: string }): FailedCommand[];
  /** Forgets the caller's own: the one of `id`, or all. */
  clear(options: { caller?: string; id?: string }): void;
  /** Hears that somebody's list changed. */
  subscribe(listener: () => void): () => void;
}

export const FailedCommands = adapterToken<FailedCommandsApi>("runtime/failed-commands");

/** Which peers of an HTTPeers mesh may reach this runtime (statewalker/statewalker-root#834): a
 * runtime answers a request a peer sends (the edge passes the peer HTTPeers proved) only when a
 * fragment provides this at the workspace level and it admits that peer; otherwise the runtime
 * is not there for the peer (404). The `system.peers` fragment provides it. Only the HTTP routes
 * cross; the WebSockets never do. */
export interface PeersApi {
  admits(peer: string): Promise<boolean>;
}

export const Peers = adapterToken<PeersApi>("runtime/peers");

/** The workspace's projects as a caller sees them (ADR projects-natures-builders-and-history 3-5):
 * found lazily per mount by the fragment that keeps the files (system.files), or declared. With a
 * `caller`, only the projects whose folders they see, without a manifest they may not read. */
export interface ProjectsApi {
  list(options?: { caller?: string; under?: string }): Promise<ProjectData[]>;
  /** The project holding `uri` (its folder, or one above it). */
  of(uri: string, options?: { caller?: string }): Promise<ProjectData | undefined>;
}
export const Projects = adapterToken<ProjectsApi>("runtime/projects");
