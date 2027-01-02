// PROTOTYPE: the app runtime: one per <user>/<name>, defines one workspace.
//
// Stored state (its "runtime configuration"), plain JSON in its kv:
//   config = { id, owner, application: { id, version }, overlay: { add: [], exclude: [] },
//              mounts: [{ name, files?: { backend, root | handle } }], projects: [{ path, … }] }
//   settings/workspace/<fragment>/<key>, settings/mount/<name>/<fragment>/<key>
// The projects here are the runtime's own: storages in this runtime (sqlite). Mounts of storages
// outside it (S3, folders, a browser's) are the user's, in their profile's setting
// `runtime/mounts`: every runtime of theirs mounts them, read at the first call after a wake and
// again when a connection opens. A secret in a mount (an S3 key) is a `vault:<key>` reference
// there; the secret is in the user's vault, sealed by a page and unsealed by one for this runtime,
// which keeps it in memory only (the `Vault` adapter).
// Active state (rebuilt on every wake, dropped on sleep): a Registry and a Workspace.
//
// Sources: kernel-legacy.core AppRuntime + runtime configuration (application ref + overlay, resolved
// versions, schema, migrations, stand-ins): packages/kernel-legacy.core/src/{app-runtime-object,
// runtime-configuration,app-runtime}.ts; settings precedence: kernel-legacy.core runtime-settings.ts and
// statewalker-root#703 Q15; do-active-runtime src/host.js.
//
// Simplified (docs/platform-notes.md §3): fragment code is bundled with the runtime, so wake just re-runs
// `contribute` (no stored contribution snapshots, no stand-ins); no versions resolution. A change
// of fragments (create, install, remove) assembles the new registry first and saves the
// configuration only if it holds together (no taken command id, every `requires` provided).
// One generic call surface for clients: call(uri, adapter, method, args), open(viewUri) and
// run(command, args).
//
// The lifecycle (statewalker-root#741):
// - the overlay names fragments and features (catalog `features`); a feature brings what it
//   includes, and excluding it drops only what nothing else includes;
// - a fragment whose `requires` nothing provides brings in the catalog fragment that does
//   ("required by", in `describe`), never stored: it goes when nothing requires it, and removing
//   it while something does is refused;
// - the configuration keeps the application's version; a newer one in the host's catalog is
//   offered (`describe().upgrade`) and applied only by `upgrade`, over the same overlay;
// - `removeRuntime` (the owner only) hides the runtime for 30 days (the host's
//   RUNTIME_REMOVAL_DAYS may shorten it): nothing is routable but the owner's `restoreRuntime`;
//   then an alarm deletes its fragment instances' storage and its own;
// - `exportRuntime` gives the document (application, overlay, projects, settings; no owner,
//   members or secret values) and, with `data`, what each fragment instance's `export` gives;
//   `importRuntime` creates a runtime from it under a new id;
// - the document carries `formatVersion`, and an older one migrates forward on wake.
//
// The app runtime is also the VIEW HUB (runtime-views.ts, docs/platform-notes.md §11): fragments publish view objects
// through the `Views` adapter, and `serve(port)` serves them to one subscriber connection (a
// WebSocket to this Durable Object, a MessagePort in process). The hub's objects are stored as
// refs and field values (kv "views") and reopened on the first connection or command after a wake.
//
// Clients attach (statewalker/statewalker-root#739): `attach` gives them the snapshot they build
// their own Workspace from (@statewalker/core.sdk's client.ts), and `serveEvents` pushes each
// `resource-changed` of this runtime's workspace to their events connections.
//
// Identity and access (statewalker/statewalker-root#740, decided on #722 and #703 R5.2): the
// handles carry no identity; the caller's token travels with the call (`CommandScope.caller`), and
// this runtime, which holds the data, enforces:
//   - the access list: users and teams (a token names its user's teams) by role, owner "admin",
//     editor "write", viewer "read"; a team may own the runtime;
//   - path rules (`rules`, and each project declaration's own, relative to its root): hidden or
//     read-only paths, compiled once per caller (@statewalker/core.sdk/access's `pathAccess`);
//   - at the entry, a hidden URI in a call's arguments answers 404 (as a missing one), and every
//     reply is redacted for the caller (`redact`: the safety net over what fragments return);
//   - in the storage: the files commands reach a project's FilesApi for their caller through
//     `GuardedFilesApi` / `FilteredFilesApi` (the `Access` adapter; fragments/system.files/ops.ts);
//   - on each view connection: frames are redacted for its user, and frames it sends that name a
//     hidden URI are dropped;
//   - in fragment instances: each call carries the envelope `{ appRuntime, principal, teams,
//     role }` when made for a caller (an adapter's `f.server`), and `accessCheck` answers an
//     instance's batched `access/check`;
//   - consent (Allow / Ask / Block) per fragment, stored in this runtime only.

import type {
  AccessApi,
  Adaptable,
  AnyFragment,
  Application,
  Catalog,
  ClientModuleInfo,
  CommandError,
  DeclaredProject,
  Envelope,
  Feature,
  ForwardedRequest,
  ForwardedResponse,
  InstallProposal,
  ResourceAccess,
  Standing,
  Writer,
} from "@statewalker/core.sdk";
import {
  Access,
  AgentGate,
  type AskCaller,
  adapterToken,
  applicationBundles,
  applicationOf,
  type CallPlace,
  type Command,
  CommandFailure,
  Content,
  checkRequires,
  commandOfTool,
  compareVersions,
  contribute,
  FailedCommands,
  type FailedCommandsApi,
  type FilesSpec,
  Fragments,
  type FragmentsApi,
  fillParams,
  type HostFragment,
  type InstalledArchive,
  type InviteRecord,
  type InviteState,
  instanceName,
  isVaultRef,
  Jobs,
  type JobsApi,
  type Kv,
  LOADED_WORKFLOW,
  loadedWorkflowScopeOf,
  Members,
  type MembersApi,
  type MountDeclaration,
  type MountPatch,
  matchHttpPath,
  mountPointOf,
  OF_MEMBERS,
  PageFiles,
  Peers,
  type Perspective,
  PLATFORM_VERSION,
  type Principal,
  PublicAddresses,
  type PublicAddressesApi,
  placeCommands,
  providedIds,
  type Question,
  type QuestionAnswer,
  type Registry,
  type ReleaseOrigin,
  type ReleaseToInstall,
  ResourceView,
  RUN_TOOL,
  type RuntimeApi,
  type RuntimeEvent,
  runAt,
  type Sealed,
  SettingChanged,
  Settings,
  type SettingsApi,
  snapshotOf,
  Texts,
  type ToolsChoice,
  toolName,
  uriPath,
  Vault,
  type VaultAnswer,
  type VaultApi,
  type VaultHeader,
  Views,
  type VisitAnswer,
  Visited,
  type VisitedApi,
  type VisitRequest,
  validate,
  vaultRef,
  Workspace,
  withCaller,
  within,
  workflowNameOf,
  workflowScopeOf,
} from "@statewalker/core.sdk";
import {
  AuthError,
  agentOf,
  covers,
  hidesWithin,
  KEY_PREFIX,
  type Level,
  levelOf,
  memberLevel,
  type PathRule,
  pathAccess,
  type Role,
  reachOf,
  redact,
  resourceOf,
  roleOf,
  type ShownAt,
  type Subject,
  shownAccess,
  shownSources,
  urisIn,
} from "@statewalker/core.sdk/access";
import {
  authorized,
  authorizeProfileWrite,
  type Facts,
  type Revocation,
  revocationOf,
  verifyToken,
} from "@statewalker/core.sdk/access/tokens";
import type { FragmentManifest } from "@statewalker/core.sdk/archive";
import { filesBackends, hostRoom } from "@statewalker/core.sdk/files";
import {
  isSlotTarget,
  type SlotTarget,
  type ViewRef,
  type ViewState,
  type ViewTarget,
} from "@statewalker/core.sdk/views";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { A2UI_VERSION, actionStatusPath, PROFILE_KEY, sendFrame } from "@statewalker/webrun-views";
import { ADDRESSES_OBJECT, type AddressTarget, publicOrigin } from "./addresses.js";
import {
  type ApplicationFacts,
  type ApplicationName,
  MAX_APPLICATION_NAME,
} from "./applications.js";
import {
  type ArchivedClient,
  type ArchiveEntry,
  repositoryVersion,
  STORE_OBJECT,
  type StoredArchive,
  type UploadedArchive,
} from "./archive-store.js";
import {
  AnswerAwaited,
  BadRequest,
  CheckedRegistry,
  inputFailure,
  RUNTIME_MESSAGES,
  RUNTIME_TEXTS,
  toldOf,
} from "./command-checks.js";
import { changed as changedNow } from "./config-change.js";
import type { Env } from "./env.js";
import { FailedRuns } from "./failed-runs.js";
import type { FragmentCell } from "./fragment-cell.js";
import { INSTALLS_OFF } from "./installs-switch.js";
import { cancelsJob, type JobCaller, JobIndex, JobSources, seesJob } from "./jobs.js";
import { sqlKv } from "./kv.js";
import { type FramePort, PageFilesHub } from "./page-files.js";
import {
  checkedParts,
  databaseSize,
  type InstanceParts,
  type RuntimeParts,
  reasonsNot,
  type TakeAnswer,
  takesFrom,
} from "./parts.js";
import { PEOPLE } from "./people.js";
import { perspectivesOf } from "./perspectives.js";
import type { ProfileCell } from "./profile-cell.js";
import { dropTables } from "./purge.js";
import { runtimePrefix } from "./rpc.js";
import { type Port, RuntimeViews } from "./runtime-views.js";
import { putTables, type StoredTable } from "./tables.js";
import {
  callDigest,
  newStateKey,
  openState,
  questionKey,
  StateRefused,
  sealState,
  type ToolInput,
  type ToolReply,
} from "./tool-input.js";
import { isOfHost, KEEPERS_ONLY, UNTRUSTED, VISITOR_ROLE } from "./trust.js";
import { FULL, isFull, Meter, metered, type Room, weigh } from "./use.js";
import { ViewStateStore } from "./view-states.js";

type ViewSnapshot = ReturnType<RuntimeViews["snapshot"]>;

/** The runtime configuration's format; an older document migrates forward on wake. */
export const FORMAT_VERSION = 2;

/** How long a removed app runtime can be restored, unless the host's policy is shorter. */
export const REMOVAL_DAYS = 30;
/** How long a removed app runtime of this host can be restored. */
export function removalDays({ RUNTIME_REMOVAL_DAYS }: Env): number {
  const policy = Number(RUNTIME_REMOVAL_DAYS);
  return RUNTIME_REMOVAL_DAYS && Number.isFinite(policy) && policy >= 0
    ? Math.min(REMOVAL_DAYS, policy)
    : REMOVAL_DAYS;
}

export interface RuntimeConfig {
  formatVersion: number;
  id: string;
  owner: string;
  application: { id: string; version: string };
  overlay: { add: string[]; exclude: string[] };
  /** Where storages attach (ADR projects-natures-builders-and-history 2): this runtime's own. */
  mounts: (string | MountDeclaration)[];
  /** Projects declared by their folders' URIs, for storages that cannot hold `.project/`: they
   * win over a manifest (ADR 6). */
  projects?: DeclaredProject[];
  /** Who else may use it, and how (the owner holds "admin"): users and teams, by level (owner
   * "admin", editor "write", viewer "read"); the authorizer's `right` facts. */
  access?: Record<string, Level>;
  /** The names of the people whose keys `access` and `rules` hold (principal -> name): what the
   * lists show, and what a new key for the same name replaces. They decide nothing. */
  people?: Record<string, string>;
  /** Path rules over the whole runtime (`setRules`); a project's own are on its declaration. */
  rules?: PathRule[];
  /** Consent per fragment (`consent`): Block refuses its install here, and only here. */
  consent?: Record<string, Consent>;
  /** Revoked tokens' ids (a grant to a peer, an agent's token): `revoke`. */
  revoked?: string[];
  /** When each revoked id's token expires (ms since the epoch): past it, the id is dropped
   * (#304). Ids revoked before this was kept have none, and stay. */
  revokedUntil?: Record<string, number>;
  /** Set by `removeRuntime`: hidden since `at`, deleted at `purgeAt` unless restored. */
  removed?: { at: string; purgeAt: string };
  /** The host-written resolved section (ADR app-runtimes-and-fragment-instances point 4, ADR
   * generic-fragment-do-and-run-time-loaded-code point 5; statewalker-root#980): each fragment
   * installed from the host's archive store, with its exact version and archive hash. Its set is
   * the runtime's repository version (`describe().repository`). Absent or empty: the host's
   * compiled-in catalog alone. An optional field of format 2, so the previous release reads the
   * document and ignores it (the ticket's rollback). */
  resolved?: Record<string, ResolvedFragment>;
}

/** A fragment of the resolved section: the version and the archive this runtime runs. */
export interface ResolvedFragment {
  version: string;
  /** The archive's hash in the store (archive-store.ts `archiveHash`). */
  archive: string;
  /** Where the release was read; absent for an archive its owner uploaded. */
  origin?: ReleaseOrigin;
  /** Its manifest's `dataVersion`. */
  data?: number;
  /** It came along with one that needs it (`ReleaseToInstall`). */
  brought?: boolean;
  /** What a rollback goes back to: its archive is kept until the next update. */
  previous?: Omit<ResolvedFragment, "previous">;
}

/** What `exportRuntime` gives and `importRuntime` takes: a stored format. */
export interface RuntimeExport {
  formatVersion: number;
  application: { id: string; version: string };
  overlay: { add: string[]; exclude: string[] };
  mounts: (string | MountDeclaration)[];
  projects?: DeclaredProject[];
  settings: {
    workspace: Record<string, unknown>;
    /** By mount name. */
    mount?: Record<string, Record<string, unknown>>;
    /** @deprecated Format 1's name of `mount`, read on import. Removed after the next release. */
    project?: Record<string, Record<string, unknown>>;
  };
  /** fragment id -> what its instance's `export` gave */
  data?: Record<string, unknown>;
}

/** What resolving a configuration against the catalog gives. */
export interface Resolved {
  application: Application;
  features: string[];
  /** The fragments the application, its features and the overlay include. */
  included: string[];
  /** fragment id -> the fragments that require it: added because nothing included provides it */
  required: Map<string, string[]>;
}

/** The host's timer for one app runtime: a Durable Object's alarm. */
export interface AlarmPort {
  set(at: number): void;
  delete(): void;
}

/** What a runtime's code is made of when its supervisor loads it per repository version
 * (statewalker/statewalker-root#982; ADR generic-fragment-do-and-run-time-loaded-code point 3):
 * its owner, whose scope of the archive store holds its archives, and its resolved section. */
export interface Repository {
  owner: string;
  resolved: Record<string, ResolvedFragment>;
}

/**
 * A runtime's port to the supervisor that runs it (core.host.workerd `runtimeSupervisor`): the
 * runtime's code holds the compiled-in catalog and the runtime halves of the archives it has
 * installed, so a change of its repository version needs new code. `reload` names the new
 * repository; the supervisor starts the runtime on its code once the call that changed it
 * returns, and calls `settle`, which applies the change (`RuntimeCell.settle`). A change made in no
 * call (a view's action, over a page's connection) says with `apply` that it may start. Without a
 * port, the host runs only its compiled-in catalog.
 */
export interface RepositoryPort {
  /** The operator has not turned installing on (installs-switch.ts): `reload` refuses it. */
  off?: boolean;
  /** `acting`: a view's action runs, and the code waits for `apply` if no call asked for it. */
  reload(repository: Repository, acting?: boolean): Promise<void>;
  /** Starts the code last asked for, unless a call runs, whose end does. */
  apply(): Promise<void>;
}

/** A change of configuration that waits for the runtime's next code (`RuntimeCell.settle`): its
 * configuration, the archives to release once it applies, and those to release if it doesn't. */
interface PendingChange {
  config: RuntimeConfig;
  /** The configuration it was made from: what else changes while it waits stays (config-change.ts). */
  from?: RuntimeConfig;
  /** Released once the change applies (an upgrade's previous archive). */
  release: UsedArchive[];
  /** Released if it doesn't (the archive an install or an upgrade marked used). */
  revert: UsedArchive[];
  /** The archives of the changes it took the place of (`#installLoaded`), the last few: their code
   * may be starting already. */
  over?: Repository["resolved"][];
}

/** An archive this runtime used. One read from a repository (`drop`) leaves the store with its last
 * use: it can be read again. */
interface UsedArchive {
  id: string;
  archive: string;
  drop?: boolean;
}
const usedArchive = (id: string, { archive, origin }: Omit<ResolvedFragment, "previous">) => ({
  id,
  archive,
  ...(origin ? { drop: true } : {}),
});

const hasClient = (manifest: FragmentManifest | undefined) =>
  !!manifest?.files.some((f) => f.role === "client");

/** Those of an installed fragment: the one it runs, and the one before its last update. */
const archivesOf = (id: string, now: ResolvedFragment | undefined): UsedArchive[] =>
  [now, now?.previous].flatMap((r) => (r ? [usedArchive(id, r)] : []));

/** Brings a stored document (a configuration, an export) to this platform's format. */
function migrate<T extends { formatVersion?: number }>(doc: T, what: string): T {
  const version = doc.formatVersion ?? 0;
  if (version > FORMAT_VERSION)
    throw new Error(`${what}: format ${version}, newer than this platform's ${FORMAT_VERSION}`);
  if (version === FORMAT_VERSION) return doc;
  let out: T = doc;
  // 0 -> 1: documents written before formatVersion (the prototype's) have the same shape
  // 1 -> 2 (statewalker-root#857; removed after the next release): `projects` were the mounts; a mount's own `projects`
  // declarations become the document's, by their folders' URIs
  const old = doc as T & { mounts?: unknown; projects?: (string | MountDeclaration)[] };
  if (version < 2 && !Array.isArray(old.mounts))
    out = { ...doc, ...splitMounts(old.projects ?? []) };
  return { ...out, formatVersion: FORMAT_VERSION };
}

/** The old shape (format 1, and `create`'s `projects`, removed after the next release): mount declarations,
 * each with its own projects under its root, as mounts and top-level declared projects. */
function splitMounts(old: (string | MountDeclaration)[]): {
  mounts: (string | MountDeclaration)[];
  projects: DeclaredProject[];
} {
  const projects: DeclaredProject[] = [];
  const mounts = old.map((m) => {
    if (typeof m === "string" || !Array.isArray(m.projects)) return m;
    const { projects: declared, ...mount } = m;
    const root = `resource://${mountPointOf(m.mountPoint ?? m.name)}`;
    for (const d of declared as DeclaredProject[]) {
      const path = String(d.path ?? "").replace(/^\/+|\/+$/g, "");
      projects.push({ ...d, path: path ? `${root}/${path}` : root });
    }
    return mount as MountDeclaration;
  });
  return { mounts, projects };
}

/** `create`'s and an import's mounts and projects: `projects` entries with no `path` are mounts
 * (the old shape: removed after the next release). */
function mountsAndProjects(o: {
  mounts?: (string | MountDeclaration)[];
  projects?: (string | MountDeclaration | DeclaredProject)[];
}): { mounts: (string | MountDeclaration)[]; projects: DeclaredProject[] } {
  const isDeclared = (p: unknown): p is DeclaredProject =>
    typeof p === "object" && p !== null && typeof (p as { path?: unknown }).path === "string";
  const declared = (o.projects ?? []).filter(isDeclared);
  const old = (o.projects ?? []).filter((p) => !isDeclared(p)) as (string | MountDeclaration)[];
  const split = splitMounts(old);
  return {
    mounts: o.mounts || old.length ? [...(o.mounts ?? []), ...split.mounts] : ["notes"],
    projects: [...split.projects, ...declared],
  };
}

/** Answers a client frame the runtime does not serve (it names what its user may not read) with
 * the refusal a command gets, "Not found" (404, the same for hidden and missing), so the client
 * that waits on it is answered: an action's outcome (its status on the surface, and the response
 * to its actionId), or a write's response (#365). A frame on a surface its user may not see is
 * answered as one on a surface that is not there (`serve`'s "gone"), so a hidden surface and a
 * missing one look the same. Other frames are dropped. */
function refuseFrame(port: Port, data: unknown, shows: (surfaceId: string) => boolean) {
  let frame: unknown = data;
  try {
    if (typeof data === "string") frame = JSON.parse(data);
  } catch {
    return;
  }
  const f = frame as {
    action?: { surfaceId?: unknown; name?: unknown; metadata?: { extensions?: unknown } };
    callAgentFunction?: { functionCallId?: unknown; surfaceId?: unknown };
  };
  const hiddenSurface = (surfaceId: unknown) => typeof surfaceId === "string" && !shows(surfaceId);
  const error = { code: "not-found", message: "Not found" };
  const send = (out: Parameters<typeof sendFrame>[1]) => sendFrame(port, out);
  if (f.action) {
    const { surfaceId, name, metadata } = f.action;
    const ext = (metadata?.extensions ?? {}) as Record<string, { actionId?: unknown } | undefined>;
    const actionId = ext[PROFILE_KEY]?.actionId;
    if (hiddenSurface(surfaceId)) {
      // as `serve` answers an action on a surface it does not show
      if (typeof actionId === "string" && actionId)
        send({
          version: A2UI_VERSION,
          agentFunctionResponse: {
            functionCallId: actionId,
            error: { code: "gone", message: `no action ${String(name)}` },
          },
        });
      return;
    }
    if (typeof surfaceId === "string" && typeof name === "string")
      send({
        version: A2UI_VERSION,
        updateDataModel: {
          surfaceId,
          path: actionStatusPath(name),
          value: {
            status: "failed",
            error: `${error.code}: ${error.message}`,
            actionId: typeof actionId === "string" ? actionId : "",
          },
        },
      });
    if (typeof actionId === "string" && actionId)
      send({ version: A2UI_VERSION, agentFunctionResponse: { functionCallId: actionId, error } });
  } else if (typeof f.callAgentFunction?.functionCallId === "string")
    send({
      version: A2UI_VERSION,
      agentFunctionResponse: {
        functionCallId: f.callAgentFunction.functionCallId,
        error: hiddenSurface(f.callAgentFunction.surfaceId)
          ? { code: "gone", message: "gone" }
          : error,
      },
    });
}

/** The fields that hold secrets: only `vault:` references may be there. */
const SECRET_FIELD =
  /^(secret|secrets|password|passphrase|token|apiKey|secretAccessKey|privateKey)$/i;
const onlyRefs = (value: unknown): boolean =>
  value == null ||
  isVaultRef(value) ||
  (Array.isArray(value) && value.every(onlyRefs)) ||
  (typeof value === "object" && !Array.isArray(value) && Object.values(value).every(onlyRefs));

/** Throws when a secret field holds a value instead of a `vault:` reference. */
function assertNoSecrets(value: unknown, path: string[] = []): void {
  if (!value || typeof value !== "object") return;
  for (const [key, v] of Object.entries(value)) assertField(key, v, [...path, key]);
}

/** One field: a secret's name (a setting's by its last segment, "<fragment>/apiKey") holds only
 * references; its value is checked inside. */
function assertField(name: string, value: unknown, at: string[]): void {
  if (SECRET_FIELD.test(name.slice(name.lastIndexOf("/") + 1)) && !onlyRefs(value))
    throw new Error(`A secret in clear at "${at.join(".")}"`);
  assertNoSecrets(value, at);
}

/** An export's document holds no secret value: its settings (by key, under project names that
 * are only names) and its projects' declarations. The instances' `data` is theirs: file bytes and
 * what fragments keep, where a project named "secrets" is a name, not a secret. */
function assertDocumentHasNoSecrets(doc: RuntimeExport): void {
  for (const [key, value] of Object.entries(doc.settings?.workspace ?? {}))
    assertField(key, value, ["settings", "workspace", key]);
  for (const [mount, values] of Object.entries(doc.settings?.mount ?? doc.settings?.project ?? {}))
    for (const [key, value] of Object.entries(values ?? {}))
      assertField(key, value, ["settings", "mount", mount, key]);
  assertNoSecrets(doc.mounts, ["mounts"]);
  assertNoSecrets(doc.projects, ["projects"]);
}

/** A refusal that answers as if the app runtime did not exist (a removed one). */
const notFound = (name: string) => ({ status: 404 as const, error: `No app runtime ${name}` });

/** A command's output as an MCP tool's `outputSchema`, which must be an object
 * (statewalker/statewalker-root#1006): a non-object output is wrapped as `{ result }`
 * (`wrapped`), and the call's result with it. */
function outputSchemaOf(output: Command["output"]) {
  if (!output) return undefined;
  if ((output as { type?: unknown }).type === "object") return { schema: output, wrapped: false };
  return {
    schema: { type: "object", properties: { result: output }, required: ["result"] },
    wrapped: true,
  };
}

/** An invite as it is stored: its state follows from the rest (`#inviteNow`). */
type StoredInvite = Omit<InviteRecord, "state">;
/** How long an invite is kept after its time is over, and how many may wait at once. */
const INVITES_KEPT = 365 * 86_400_000;
const MAX_WAITING = 100;

/** The tokens every app runtime provides itself (#runtimeAdapters). */
const RUNTIME_PROVIDED = new Set([
  Settings.id,
  Views.id,
  PageFiles.id,
  Vault.id,
  Access.id,
  Members.id,
  Fragments.id,
  Jobs.id,
]);

/** An owner's consent to a fragment in one app runtime (system.security's Allow / Ask / Block).
 * Ask, the default, asks the owner: installing it is the answer, and records Allow. */
export type Consent = "allow" | "ask" | "block";
const CONSENTS: readonly Consent[] = ["allow", "ask", "block"];
const MODES = ["hidden", "read", "write"];

/** What a public method needs (@statewalker/core.sdk/access): its operation's name and level. */
const NEEDS: Record<string, Level> = {
  attach: "read",
  card: "read",
  rename: "admin",
  openapi: "read",
  describe: "read",
  commands: "read",
  tools: "read",
  instructions: "read",
  clientModules: "read",
  clientHalf: "read",
  readContent: "read",
  writeContent: "write",
  create: "admin",
  install: "admin",
  remove: "admin",
  upgrade: "admin",
  upgradeFragment: "admin",
  archives: "admin",
  uploadArchive: "admin",
  removeArchive: "admin",
  removeRuntime: "admin",
  leaveRuntime: "read",
  restoreRuntime: "admin",
  exportRuntime: "admin",
  importRuntime: "admin",
  parts: "admin",
  canTake: "admin",
  share: "admin",
  revoke: "admin",
  setRules: "admin",
  invites: "admin",
  cancelInvite: "admin",
  recordInvite: "admin",
  consent: "admin",
};
/** The public methods an OpenAPI document lists under `api/`: not those with routes of their
 * own (commands, content, the forwarded fetch, discovery) nor a new runtime's. */
const API_LISTED = new Set(Object.keys(NEEDS));
for (const m of [
  "recordInvite",
  "readContent",
  "writeContent",
  "openapi",
  "card",
  "create",
  "importRuntime",
  "canTake",
])
  API_LISTED.delete(m);
/** The envelope of a failure answered with `code` (ADR fragment-declaration-api, point 10): its
 * `data` as `data` says, if any; any code when `code` is undefined. */
const errorEnvelope = (code?: string, data?: unknown) => ({
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: code === undefined ? { type: "string" } : { const: code },
        message: { type: "string" },
        ...(data !== undefined ? { data } : {}),
      },
      required: ["code", "message", ...(data !== undefined ? ["data"] : [])],
    },
  },
  required: ["error"],
});
const json = (schema: unknown) => ({ content: { "application/json": { schema } } });
/** The data of `invalid-input`: the problems, each where and what. */
const INVALID_INPUT = {
  type: "object",
  properties: {
    problems: {
      type: "array",
      items: {
        type: "object",
        properties: { at: { type: "string" }, message: { type: "string" } },
        required: ["at", "message"],
      },
    },
  },
  required: ["problems"],
};
/** The failures every operation may answer: refused for access, or internal. */
const REFUSED = {
  "403": { description: "Not allowed to the caller", ...json(errorEnvelope("forbidden")) },
  "500": { description: "An internal error", ...json(errorEnvelope("internal")) },
};
const OK = {
  "200": { description: "OK" },
  ...REFUSED,
  default: { description: "A failure", ...json(errorEnvelope()) },
};
/** A command's responses (statewalker/statewalker-root#1006): `200` its output (`{ value }` on
 * `<prefix>/commands/<id>`, as it is on a declared route), `400` `invalid-input` (or `bad-request`
 * for a body the edge cannot read), `422` one of its
 * declared errors' envelopes, `500` `internal` and `403` for access. */
function commandResponses(c: Command, value: boolean) {
  const output = c.output ?? {};
  const declared = Object.entries(c.errors ?? {});
  return {
    "200": {
      description: "Its result",
      ...json(
        value ? { type: "object", properties: { value: output }, required: ["value"] } : output,
      ),
    },
    "400": {
      description: "The arguments do not fit its input, or the body is not JSON",
      ...json({
        oneOf: [errorEnvelope("invalid-input", INVALID_INPUT), errorEnvelope("bad-request")],
      }),
    },
    ...REFUSED,
    ...(declared.length
      ? {
          "422": {
            description: "One of its declared errors",
            ...json({ oneOf: declared.map(([code, data]) => errorEnvelope(code, data)) }),
          },
        }
      : {}),
  };
}
const API_ARGS = { type: "object", properties: { args: { type: "array" } } };
const URI_PARAM = { name: "uri", in: "query", required: true, schema: { type: "string" } };
const PATH_PARAM = { name: "path", in: "path", required: true, schema: { type: "string" } };
/** Methods only the runtime's owner may call, whatever the rights others hold. */
// the archive store is the host's: only a runtime's owner reaches it through the runtime, until
// statewalker-root#967 decides who publishes to a host
const OWNER_ONLY = new Set([
  "removeRuntime",
  "restoreRuntime",
  "parts",
  "uploadArchive",
  "removeArchive",
]);
/** How long a member's write is waited for its change (ms), and how many are noted before old ones
 * are let go. */
const WRITING_MS = 30_000;
const MAX_WRITING = 1000;

/** The methods whose URIs and replies the caller's path rules apply to. */
const DATA = new Set(["run", "tool", "httpCommand", "readContent", "writeContent"]);
/** The methods that run a command: authorized as `run`, with the command's facts. */
const RUNS = new Set(["run", "tool", "httpCommand"]);

/** What an agent's program calls itself, as a person is shown it: one short line. */
const clientName = (name: unknown): string | undefined => {
  if (typeof name !== "string") return undefined;
  const line = name
    .slice(0, 1000)
    .replace(/[\p{C}\p{Z}\s]+/gu, " ")
    .trim();
  return [...line].slice(0, 60).join("") || undefined;
};
const OPERATION: Record<string, string> = {
  readContent: "read-content",
  writeContent: "write-content",
};

/** The connections a runtime serves: its view hub, an attached client's events, a page's
 * storages. */
export type ConnectionKind = "runtime" | "events" | "storage";

interface EventsConnection {
  user?: string;
  /** The agent the token was narrowed for, if any. */
  agent?: string;
  token?: string;
  close?: () => void;
}

/** One authorized or refused call at the runtime's entry points; never a token. */
export interface AuditLine {
  id: string;
  at: string;
  user?: string;
  runtime: string;
  operation: string;
  command?: string;
  resource?: string;
  decision: "allow" | "deny";
  reason?: string;
}

/** What `entry` answers: the method's value, or why it was refused (404: no such tool). */
export type EntryReply =
  | { value: unknown }
  | {
      status: 400 | 401 | 403 | 404 | 422 | 500;
      error: string;
      /** A command's failure as its caller is answered (command-checks.ts). */
      failure?: CommandError;
    };

/** The status a command's failure is answered with: 400 for a refused input, 500 for `internal`,
 * 422 for a declared error. */
export const failureStatus = (code: string): 400 | 422 | 500 =>
  code === "invalid-input" ? 400 : code === "internal" ? 500 : 422;

export interface CreateOptions {
  id: string;
  owner: string;
  application: string;
  overlay?: { add?: string[]; exclude?: string[] };
  /** Its mounts ("notes" when neither these nor old-shape `projects` are given). */
  mounts?: (string | MountDeclaration)[];
  /** Its declared projects. Removed after the next release: entries with no `path` are mounts
   * (the old shape). */
  projects?: (string | MountDeclaration | DeclaredProject)[];
}

interface Active {
  registry: Registry;
  workspace: Workspace;
  /** fragment id -> its runtime half's listeners of its instance's events (`f.on`) */
  listeners: Map<string, Set<(event: unknown) => void>>;
  /** fragment id -> its runtime half's answer to its objects' calls back (`f.answer`) */
  answers: Map<string, (op: string, args: unknown[]) => unknown>;
  /** Its fragments' `start`s, run once it is the runtime's (`#activate`), and what stops them. */
  /** Each fragment's `start`, with the fragment it is. */
  starts: { fragment: string; start: () => (() => void) | undefined }[];
  stops: (() => void)[];
}

/** The profile setting that holds the user's mounts. */
export const USER_MOUNTS = "runtime/mounts";

const nameOf = (p: string | MountDeclaration) => (typeof p === "string" ? p : p.name);

/** The backends whose files are this runtime's only: its database (the default) and its memory. */
const OWN_BACKENDS: unknown[] = ["sqlite", "memory"];

/** A project on a storage outside this runtime: the user's. A runtime's own storage holds this
 * runtime's files only, so it stays in its configuration. */
const isUserMount = (p: string | MountDeclaration): p is MountDeclaration =>
  typeof p !== "string" &&
  !p.shows &&
  !p.ofRuntime &&
  !!p.files &&
  !OWN_BACKENDS.includes((p.files as { backend?: string }).backend);

/** The size of each of its instances' databases, by name, and the room its owner had left at the last
 * report (use.ts). */
const SIZES = "use/size/";
const ROOM = "use/room";
const tooMany = (most: number) =>
  `You can have at most ${most} applications here: delete one for good, or ask a keeper of this server for more`;

export class RuntimeCell {
  kv: Kv;
  readonly wakes: number;
  #storage: DoSqlStorage;
  #meter = new Meter();
  #room: Room | undefined;
  /** The job index (jobs.ts), in this cell's storage. */
  #jobIndex: JobIndex | undefined;
  #alarms: AlarmPort | undefined;
  /** fragment id -> calls to its instance since this wake */
  readonly links: Record<string, number> = {};
  #env: Env;
  #catalog: Catalog;
  #active: Active | undefined;
  #hub: Promise<RuntimeViews> | undefined;
  /** The hub as soon as it exists, before its snapshot is restored: what fragments reach through
   * `Views` (a view's load may use it while the hub restores that very view). */
  #hubObject: RuntimeViews | undefined;
  /** The user's mounts as last read from their profile; undefined until the first read. */
  #mounts: MountDeclaration[] | undefined;
  /** Secrets unsealed for this runtime, by vault key: in memory only, gone at sleep. */
  #secrets = new Map<string, Promise<unknown>>();
  /** The attached clients' events connections (`serveEvents`): each one's sender, and who it is
   * for (checked again when access is taken back: `share`, `revoke`). */
  #events = new Map<(event: RuntimeEvent) => void, EventsConnection>();
  /** The members' view connections: each one's token, and how to end it once the token no longer
   * holds (access taken back). */
  #viewers = new Set<{ user: string; readOnly: boolean; token: string; close: () => void }>();
  /** The admins whose pages serve their storages here, each with how to end that. */
  #lenders = new Set<{ user: string; token: string; close: () => void }>();
  /** Who hears the members change (`Members.onChange`). */
  #membersListeners = new Set<() => void>();
  /** The last entry-point decisions (in memory; a real host ships them to its logs). */
  #audit: AuditLine[] = [];
  /** Path rules compiled per subject (the rules and the subject are the key). */
  #compiled = new Map<string, (uri: string) => ResourceAccess>();
  /** Callers' tokens verified lately: their user and teams, until `until` (then verified again). */
  /** Who was let write a resource last, until its change is told (`AccessApi.writer`). */
  #writing = new Map<string, Writer & { at: number }>();
  /** The peer the entry proved for a token lately (HTTPeers): what that token runs in process is
   * authorized with it as the entry authorized it (a grant narrowed to a peer, #345). */
  #peerOf = new Map<string, string>();
  #verified = new Map<string, { user: string; teams: string[]; agent?: string; until: number }>();
  /** The callers of the job steps running now (`jobStep`): an unguessable handle, held in memory
   * while its step runs, for the job's starter (and agent). Never a token: the edge refuses it. */
  #stepCallers = new Map<string, { user: string; agent?: string }>();
  #runtime: RuntimeApi = {
    addMount: async (declaration, o) => void (await this.addMount(declaration, o?.caller)),
    removeMount: async (name, o) => void (await this.removeMount(name, o?.caller)),
    updateMount: async (name, patch, o) => void (await this.updateMount(name, patch, o?.caller)),
    mountNames: async () => {
      await this.#ready();
      return [
        ...new Set([...this.#ws.mounts(), ...(await this.#readMounts())].map(({ name }) => name)),
      ];
    },
    // removed after the next release (statewalker-root#857)
    addProject: async (declaration, o) => void (await this.addMount(declaration, o?.caller)),
    removeProject: async (name, o) => void (await this.removeMount(name, o?.caller)),
    updateProject: async (name, patch, o) => void (await this.updateMount(name, patch, o?.caller)),
    run: async (
      command: { id: string },
      args: unknown,
      options?: { target?: ViewTarget },
    ): Promise<never> => {
      if (!options?.target) return (await this.run(command.id, args)) as never;
      await this.#ready();
      return (await runAt(this.#ws, { command: command.id, args }, options, {}, (place) =>
        this.run(command.id, args, undefined, place),
      )) as never;
    },
    backends: filesBackends,
    principal: (o) => this.principal(o?.caller),
    member: (user) => this.member(user),
    proposeInstall: async (ids, o) => this.proposeInstall(ids, o?.caller, o?.reason),
  };

  /** The supervisor's port, when this runtime's code is loaded per repository version. */
  #repository: RepositoryPort | undefined;

  constructor(
    storage: DoSqlStorage,
    env: Env,
    catalog: Catalog,
    alarms?: AlarmPort,
    repository?: RepositoryPort,
  ) {
    this.#storage = metered(storage, this.#meter);
    this.#alarms = alarms;
    this.#repository = repository;
    this.kv = sqlKv(this.#storage.sql);
    this.#room = this.kv.get<Room>(ROOM);
    this.#meter.hold(this.#room, () => databaseSize(this.#storage));
    this.#env = env;
    this.#catalog = catalog;
    this.wakes = (this.kv.get<number>("_wakes") ?? 0) + 1;
    this.kv.put("_wakes", this.wakes);
  }

  // ---- lifecycle --------------------------------------------------------------------------

  async create({ id, owner, application, overlay = {}, ...where }: CreateOptions) {
    if (this.kv.get("config")) throw new Error(`App runtime ${id} exists`);
    const app = this.#catalog.applications.get(application);
    if (!app) throw new Error(`No application "${application}"`);
    const config: RuntimeConfig = {
      formatVersion: FORMAT_VERSION,
      id,
      owner,
      application: { id: app.id, version: app.version },
      overlay: { add: overlay.add ?? [], exclude: overlay.exclude ?? [] },
      ...mountsAndProjects(where),
    };
    this.#commit(config);
    await this.#index(owner, true);
    await this.#takeAddress(true);
    this.kv.put("indexed", true);
    await this.register();
    // so that it is held to the room its owner has from the start
    if (this.#env.AUTH_OPEN === "1") await this.reportUse();
    return config;
  }

  /** Tells the host's list of applications (applications.ts) what this one is now; it answers with
   * its ID and its name, which are kept here too. A host that can't be asked now is told at the next
   * change, or when a page opens. */
  async register(): Promise<ApplicationName | undefined> {
    const config = this.kv.get<RuntimeConfig>("config");
    if (!config) return undefined;
    const known = this.kv.get<ApplicationName>("listed");
    const facts: ApplicationFacts = {
      kind: config.application.id,
      owner: config.owner,
      members: config.access ?? {},
      ...(known ? { known } : {}),
      ...(config.people ? { names: config.people } : {}),
      ...(config.removed ? { removed: Date.parse(config.removed.purgeAt) } : {}),
    };
    try {
      const its = await this.#host().call("hostApplication", [config.id, facts]);
      if (its.id !== known?.id || its.name !== known.name || its.owner !== known.owner)
        this.kv.put("listed", its);
      return its;
    } catch (e) {
      console.warn(`${config.id}: the host's list of applications was not told`, e);
      return known;
    }
  }

  #host = () => this.#env.PROFILE.getByName(PEOPLE);

  // ---- what it uses (use.ts) --------------------------------------------------------------

  /** The instances of fragments that did something since the last report. */
  #busy = new Set<string>();
  #reporting: ReturnType<typeof setTimeout> | undefined;
  #reported: Promise<void> = Promise.resolve();

  /** This runtime, and the instance `name` of a fragment of its (`<fragment>[:<key>]`), is used: told to the host in a
   * while; at once when nobody is connected, or its owner had no room left. */
  #used(name?: string) {
    this.#meter.active();
    if (name) this.#busy.add(name);
    if (this.#reporting !== undefined) return;
    // while it waits the host can't put it to sleep: with nobody connected, hardly at all
    const open = isFull(this.#room) ? 5_000 : 30_000;
    this.#reporting = setTimeout(() => this.#tell(), this.#connections.size ? open : 100);
    // (on Node) it keeps no process alive
    (this.#reporting as { unref?: () => void }).unref?.();
  }

  #tell() {
    void this.reportUse().catch((e) => {
      // it moved or was deleted meanwhile: there is nothing of it to tell
      if (e?.name !== "ObjectClosedError") console.warn("The host was not told what was used", e);
    });
  }

  /** Tells the host what this runtime and its fragments' instances used since the last time, and
   * learns what room its owner has left. */
  reportUse(): Promise<void> {
    clearTimeout(this.#reporting);
    this.#reporting = undefined;
    this.#reported = this.#reported.catch(() => {}).then(() => this.#report());
    return this.#reported;
  }

  async #report() {
    const config = this.kv.get<RuntimeConfig>("config");
    if (!config) return;
    const { id } = config;
    const busy = this.#busy;
    this.#busy = new Set();
    // by instance: `<fragment>`, and `<fragment>:<key>` of a keyed one
    const sizes = new Map(
      this.kv.list(SIZES).map(([k, bytes]) => [k.slice(SIZES.length), Number(bytes)]),
    );
    const gone = (name: string) => {
      sizes.delete(name);
      this.kv.delete(`${SIZES}${name}`);
    };
    const ask = async (fragment: string, key?: string): Promise<string[]> => {
      const instance = this.#env.FRAGMENT.getByName(instanceName(id, fragment, key));
      const { keys, called, bytes, counts } = await instance.call("instanceUse", []);
      for (const k of called) busy.add(`${fragment}:${k}`);
      const name = key === undefined ? fragment : `${fragment}:${key}`;
      this.#meter.add(counts);
      if (sizes.get(name) !== bytes) this.kv.put(`${SIZES}${name}`, bytes);
      sizes.set(name, bytes);
      return keys;
    };
    const fragments = this.kv.get<string[]>("instances") ?? [];
    for (const name of [...sizes.keys()])
      if (!fragments.includes(name.split(":", 1)[0] ?? "")) gone(name);
    for (const fragment of fragments) {
      const keyed = [...busy].filter((name) => name.startsWith(`${fragment}:`));
      if (sizes.has(fragment) && !busy.has(fragment) && !keyed.length) continue;
      const keys = new Set((await ask(fragment)).map((key) => `${fragment}:${key}`));
      for (const name of [...sizes.keys()])
        if (name.startsWith(`${fragment}:`) && !keys.has(name)) gone(name);
      // (one that is asked may name others that it called, which come after it in `busy`)
      for (const name of keys) if (!sizes.has(name)) busy.add(name);
      for (const name of busy)
        if (keys.has(name)) await ask(fragment, name.slice(fragment.length + 1));
    }
    if (!this.kv.get("listed")) await this.register();
    const bytes = [...sizes.values()].reduce((a, b) => a + b, databaseSize(this.#storage));
    const counts = this.#meter.take();
    try {
      const left = await this.#host().call("hostUse", [
        ...[id, bytes, counts, this.#env.AUTH_OPEN === "1"],
      ] as Parameters<ProfileCell["hostUse"]>);
      this.#room = { left: left ?? null, at: Date.now() };
    } catch (e) {
      this.#meter.add(counts); // told the next time
      throw e;
    }
    if (this.#room.left !== null || this.kv.get<Room>(ROOM)?.left !== null)
      this.kv.put(ROOM, this.#room);
    this.#meter.hold(this.#room, () => databaseSize(this.#storage));
  }

  /** Gives this application another name. */
  async rename(name: unknown): Promise<ApplicationName> {
    const given = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
    if (!given || given.length > MAX_APPLICATION_NAME)
      throw new BadRequest(`rename: a name of 1 to ${MAX_APPLICATION_NAME} characters`);
    await this.register();
    const its = await this.#host().call("hostRenameApplication", [this.config.id, given]);
    if (!its) throw new Error("The host's list of applications does not answer");
    this.kv.put("listed", { ...this.kv.get<ApplicationName>("listed"), ...its });
    return its;
  }

  /** Lists this runtime in `who`'s profile (a user or a team), or takes it off: the index
   * host.json reads (statewalker/statewalker-root#834). */
  async #index(who: string, listed: boolean) {
    const id = this.kv.get<RuntimeConfig>("config")?.id;
    if (!id) return;
    await this.#env.PROFILE.getByName(who).call(listed ? "listRuntime" : "unlistRuntime", [id]);
  }

  /** Records that this runtime's address is taken (or free again) with the team it is under, whose
   * other members can't know it otherwise: its owner's own list has the rest (`canTake`). */
  async #takeAddress(taken: boolean) {
    const config = this.kv.get<RuntimeConfig>("config");
    const under = config?.id.split("/")[0];
    if (!config || !under || under === config.owner) return;
    await this.#env.PROFILE.getByName(under).call(taken ? "takeAddress" : "freeAddress", [
      config.id,
    ]);
    if (taken) this.kv.put("addressed", true);
  }

  get config(): RuntimeConfig {
    const stored = this.kv.get<RuntimeConfig>("config");
    if (!stored) throw new Error("App runtime not created");
    const config = migrate(stored, `App runtime ${stored.id}`);
    if (config !== stored) {
      // format 1 kept a mount's settings as "project" settings: removed after the next release
      // (statewalker-root#857)
      if ((stored.formatVersion ?? 0) < 2)
        for (const [k, v] of this.kv.list("settings/project/")) {
          this.kv.put(`settings/mount/${k.slice("settings/project/".length)}`, v);
          this.kv.delete(k);
        }
      this.kv.put("config", config);
    }
    return config;
  }

  /** Every fragment of the runtime: those included, then those added because they are required. */
  fragmentIds(config: RuntimeConfig = this.config): string[] {
    const r = this.#resolve(config);
    return [...r.included, ...r.required.keys()];
  }

  /** The fragments of a stored configuration, none if there is none or it no longer resolves. */
  #fragmentIdsOf(config: RuntimeConfig | undefined): string[] {
    if (!config) return [];
    try {
      return this.fragmentIds(config);
    } catch {
      return [];
    }
  }

  /** The application at the configuration's version (the newest, if the host dropped it). */
  #application(config: RuntimeConfig): Application {
    const app = applicationOf(this.#catalog, config.application);
    if (!app) throw new Error(`No application "${config.application.id}"`);
    return app;
  }

  /** Flattens the application, its features and the overlay into fragments, then adds a provider
   * for every token a fragment requires and nothing included provides. Throws on an unknown id,
   * and when the only provider of a required token is excluded. */
  #resolve(config: RuntimeConfig): Resolved {
    const catalog = this.#catalog;
    const application = this.#application(config);
    const excluded = new Set(config.overlay.exclude);
    const features: string[] = [];
    const included: string[] = [];
    const visit = (id: string) => {
      if (excluded.has(id) || features.includes(id) || included.includes(id)) return;
      const feature = catalog.features.get(id);
      if (feature) {
        features.push(id);
        for (const inner of feature.includes) visit(inner);
      } else if (catalog.fragments.has(id)) included.push(id);
      else throw new Error(`No fragment or feature "${id}"`);
    };
    for (const id of [
      ...application.fragments,
      ...(application.features ?? []),
      ...config.overlay.add,
    ])
      visit(id);

    const required = new Map<string, string[]>();
    const provided = new Set(RUNTIME_PROVIDED);
    const queue = [...included];
    for (const id of included) for (const p of this.#provides(id)) provided.add(p);
    while (queue.length) {
      const id = queue.shift() as string;
      for (const token of catalog.fragments.get(id)?.requires ?? []) {
        // the runtime's own (settings, views…): no fragment is required for it, even one that
        // also provides it (system.files gives resources their projects' settings)
        if (RUNTIME_PROVIDED.has(token.id)) continue;
        if (provided.has(token.id)) {
          const by = required.get(this.#providerAmong(token.id, required) ?? "");
          if (by && !by.includes(id)) by.push(id);
          continue;
        }
        const candidates = this.#providers(token.id);
        const provider = candidates.find((c) => !excluded.has(c));
        if (!provider) {
          if (candidates.length)
            throw new Error(`Fragment "${candidates[0]}" is required by "${id}"`);
          continue; // nothing in the catalog provides it: checkRequires names it
        }
        required.set(provider, [id]);
        for (const p of this.#provides(provider)) provided.add(p);
        queue.push(provider);
      }
    }
    return { application, features, included, required };
  }

  /** The fragment among those `required` that provides `tokenId`, if one does. */
  #providerAmong(tokenId: string, required: Map<string, string[]>): string | undefined {
    for (const id of required.keys()) if (this.#provides(id).includes(tokenId)) return id;
    return undefined;
  }

  #provided = new Map<string, string[]>();

  /** The adapter and command ids a fragment contributes (read once). */
  #provides(id: string): string[] {
    let ids = this.#provided.get(id);
    if (!ids) {
      const fragment = this.#catalog.fragments.get(id);
      ids = fragment ? providedIds(fragment) : [];
      this.#provided.set(id, ids);
    }
    return ids;
  }

  /** The catalog's fragments (not sidecars) that contribute `tokenId`, in catalog order. */
  #providers(tokenId: string): string[] {
    return [...this.#catalog.fragments.values()]
      .filter((f) => !f.sidecarOf && this.#provides(f.id).includes(tokenId))
      .map((f) => f.id);
  }

  /** The catalog's sidecars of these fragments (their languages), but those the overlay excludes:
   * a runtime has a fragment's sidecars without naming them, and drops one by excluding it. */
  sidecarIds(config: RuntimeConfig = this.config): string[] {
    const main = new Set(this.fragmentIds(config));
    return [...this.#catalog.fragments.values()]
      .filter((f) => f.sidecarOf && main.has(f.sidecarOf) && !config.overlay.exclude.includes(f.id))
      .map((f) => f.id);
  }

  get #ws(): Workspace {
    if (!this.#active) {
      this.#active = this.#assemble(this.config);
      this.#activate(this.#active);
    }
    return this.#active.workspace;
  }

  /** The fragment whose `start` runs now (#activate), if one does. */
  #starting: string | undefined;

  /** Stops what the fragments' `start`s of a workspace no longer the runtime's began. */
  #deactivate(active: Active | undefined) {
    for (const stop of active?.stops.splice(0) ?? [])
      try {
        stop();
      } catch (e) {
        console.error("A fragment's stop failed:", e);
      }
  }

  /** Runs the fragments' `start`s of the workspace that is now the runtime's. */
  #activate(active: Active) {
    for (const { fragment, start } of active.starts)
      try {
        // what the fragment provides while it starts is its own (`Jobs.provide`)
        this.#starting = fragment;
        const stop = start();
        if (stop) active.stops.push(stop);
      } catch (e) {
        console.error("A fragment's start failed:", e);
      } finally {
        this.#starting = undefined;
      }
  }

  /** The registry and workspace a configuration gives; throws if its fragments do not fit. */
  #assemble(config: RuntimeConfig): Active {
    // its commands run with their input, result and failures checked (command-checks.ts)
    const registry = new CheckedRegistry(() => workspace);
    const workspace: Workspace = new Workspace({
      id: config.id,
      registry,
      mounts: [...config.mounts, ...this.#userMounts(config)],
      declared: this.#declared(config),
    });
    this.#runtimeAdapters(registry, config, () => workspace);
    const runtime = this.#runtime;
    const fragments = [...this.fragmentIds(config), ...this.sidecarIds(config)].map((id) => {
      const fragment = this.#catalog.fragments.get(id);
      if (!fragment) throw new Error(`No fragment "${id}"`);
      return fragment;
    });
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const listen = (id: string) => (listener: (event: unknown) => void) => {
      const set = listeners.get(id) ?? new Set();
      listeners.set(id, set);
      set.add(listener);
      return () => void set.delete(listener);
    };
    const answers = new Map<string, (op: string, args: unknown[]) => unknown>();
    const answer = (id: string) => (handler: (op: string, args: unknown[]) => unknown) => {
      answers.set(id, handler);
      return () => {
        if (answers.get(id) === handler) answers.delete(id);
      };
    };
    const starts: Active["starts"] = [];
    for (const fragment of fragments) {
      const start = contribute(
        registry,
        fragment,
        this.#link(config.id, fragment.id),
        { workspace, runtime },
        listen(fragment.id),
        answer(fragment.id),
      );
      if (start) starts.push({ fragment: fragment.id, start });
    }
    // the application's rewording of the chrome's texts, above every bundle (statewalker-root#916)
    for (const bundle of applicationBundles(this.#application(config)))
      registry.addMessages(bundle);
    checkRequires(registry, fragments);
    workspace.onChange((uri) => {
      if (this.#active?.workspace !== workspace) return;
      void this.#hub?.then((hub) => hub.resourceChanged(uri));
      for (const [send, who] of this.#events)
        if (this.#hears(who, uri)) send({ type: "resource-changed", uri });
    });
    // the one subscription to the workspace's typed changes (`changeToken`), whoever announces
    // them (a command's adapter, an agent's call, a server part's Workflow): the hub reloads the
    // objects whose types declare them, once per turn. A hub not reopened since a wake has
    // nothing open to reload: it loads every object when it reopens.
    workspace.onPublish((change, payload) => {
      if (this.#active?.workspace !== workspace) return;
      void this.#hub?.then((hub) => hub.changed(change, payload));
    });
    // what was read while no page held a storage, or its key, is read again once one is there
    this.#pageFiles.onReturn = () => {
      if (this.#active?.workspace !== workspace) return;
      for (const mount of workspace.storages()) workspace.changed(mount.root);
    };
    return { registry, workspace, listeners, answers, starts, stops: [] };
  }

  /** Assemble, then save: a configuration that does not fit is never stored. */
  #commit(config: RuntimeConfig): void {
    const active = this.#assemble(config);
    const previous = this.#fragmentIdsOf(this.kv.get<RuntimeConfig>("config"));
    this.kv.put("config", config);
    // what its data is written by stays known once the fragment left, as its data does
    for (const [id, { data }] of Object.entries(config.resolved ?? {}))
      if (data && data > this.#dataOf(id)) this.kv.put(`dataVersion/${id}`, data);
    // the fragments that left: their commands fail as removed (`run`); one back is no longer
    const now = this.fragmentIds(config);
    const left = [
      ...(this.kv.get<string[]>("left") ?? []),
      ...previous.filter((f) => !now.includes(f)),
    ].filter((f, i, all) => !now.includes(f) && all.indexOf(f) === i);
    if (left.length) this.kv.put("left", left);
    else this.kv.delete("left");
    const before = this.#active;
    this.#active = active;
    this.#deactivate(before);
    this.#activate(active);
    // objects of a removed fragment's types go; the others reload, as the fragments' menus,
    // settings and texts (a language's sidecar) may have changed
    void this.#hub?.then(async (hub) => {
      hub.prune();
      for (const id of await hub.list()) void hub.reload(id);
    });
  }

  // ---- the user's mounts (their profile) --------------------------------------------------

  #profile() {
    return this.#env.PROFILE.getByName(this.config.owner);
  }

  /** The user's mounts this runtime shows: not one whose name or mount point its own projects
   * have (its own win). */
  #userMounts(config: RuntimeConfig = this.config): MountDeclaration[] {
    const own = config.mounts.map((p) => (typeof p === "string" ? { name: p } : p));
    const names = new Set(own.map((p) => p.name));
    const points = new Set(own.map((p) => p.mountPoint ?? p.name));
    return (this.#mounts ?? []).filter(
      (m) => !names.has(m.name) && !points.has(m.mountPoint ?? m.name),
    );
  }

  /** Every project: its own, then the user's. */
  #allMounts(): (string | MountDeclaration)[] {
    return [...this.config.mounts, ...this.#userMounts()];
  }

  async #readMounts(): Promise<MountDeclaration[]> {
    return ((await this.#profile().call("getSetting", [USER_MOUNTS])) ?? []) as MountDeclaration[];
  }

  /** Changes one of the user's mounts, in their profile's own step: their other runtimes may be
   * changing theirs, which `#refreshMounts` brings here once this one is done. `change`: a new
   * mount, what changes of the one there is, or null when it goes. */
  async #writeMount(name: string, change: MountDeclaration | MountPatch | null): Promise<void> {
    await this.#profile().call("setNamed", [USER_MOUNTS, name, change]);
    const mounts = this.#mounts ?? [];
    if (!change) this.#mounts = mounts.filter((m) => m.name !== name);
    else if ("name" in change) this.#mounts = [...mounts, change];
    else this.#mounts = mounts.map((m) => (m.name === name ? { ...m, ...change } : m));
  }

  /** Reads the user's mounts once a wake (before anything uses the workspace). */
  async #ready(): Promise<void> {
    if (!this.#resumed) await this.#resume();
    if (!this.#mounts) await this.#refreshMounts();
    if (!this.#indexChecked) await this.#backfillIndex();
  }

  /** Whether this wake asked the supervisor for its code, or need not. */
  #resumed = false;

  /** A host that stopped before the code a change asked for had started kept the change, not the
   * request: once, on a wake, it is asked for again. */
  async #resume() {
    const pending = this.kv.get<PendingChange>("pending");
    if (pending) await this.#askFor(pending.config);
    else if (this.kv.get("leaving")) await this.#reload();
    this.#resumed = true;
  }

  #indexChecked = false;

  /** A runtime made before its users' profiles indexed it (#315) is missing from host.json: once,
   * on its first wake, it lists itself in its owner's and its members' profiles (#316). */
  async #backfillIndex() {
    this.#indexChecked = true;
    const config = this.kv.get<RuntimeConfig>("config");
    if (config && !this.kv.get("addressed")) await this.#takeAddress(true);
    if (!config || this.kv.get("indexed")) return;
    for (const who of [config.owner, ...Object.keys(config.access ?? {})])
      await this.#index(who, true);
    this.kv.put("indexed", true);
  }

  /** The projects declared: the configuration's, then (removed after the next release,
   * statewalker-root#857) those a user's mount in their profile still declares itself, as #341
   * stored them, under its root. */
  #declared(config: RuntimeConfig = this.config): DeclaredProject[] {
    return [...(config.projects ?? []), ...splitMounts(this.#userMounts(config)).projects];
  }

  /** Reads the user's mounts again (another runtime of theirs may have changed them) and mounts
   * or unmounts what changed; the open views reload. */
  async #refreshMounts(): Promise<void> {
    const mounts = await this.#readMounts();
    let changed = JSON.stringify(this.#mounts ?? []) !== JSON.stringify(mounts);
    this.#mounts = mounts;
    if (!this.#active) return; // assembled with them later
    // against what is mounted, not what was read before: a change under way may have met an answer
    // older than itself
    const ws = this.#active.workspace;
    const own = new Set(this.config.mounts.map(nameOf));
    const wanted = new Map(this.#userMounts().map((m) => [m.name, m]));
    for (const p of ws.mounts())
      if (!own.has(p.name) && !wanted.has(p.name)) {
        this.#dropShown(p.name);
        ws.removeMount(p.name);
        changed = true;
      }
    for (const m of wanted.values()) {
      const current = ws.mounts().find((p) => p.name === m.name);
      if (current && JSON.stringify(current.options) === JSON.stringify(m)) continue;
      if (current) {
        this.#dropShown(m.name);
        ws.removeMount(m.name);
      }
      ws.addMount(m);
      changed = true;
    }
    if (!changed) return;
    ws.setDeclaredProjects(this.#declared());
    void this.#hub?.then(async (hub) => {
      for (const id of await hub.list()) void hub.reload(id);
    });
  }

  // ---- the view hub -----------------------------------------------------------------------

  /** What the members' pages keep of the views they draw. */
  #viewStates(): ViewStateStore {
    this.#states ??= new ViewStateStore(this.kv);
    return this.#states;
  }
  #states: ViewStateStore | undefined;

  /** The hub, reopened from the stored snapshot on first use after a wake. */
  #views(): Promise<RuntimeViews> {
    this.#hub ??= (async () => {
      const self = this;
      const hub = new RuntimeViews(
        (type) => this.#active?.registry.viewType(type),
        {
          get workspace() {
            return self.#ws;
          },
          runtime: this.#runtime,
        },
        this.#viewStates(),
      );
      this.#hubObject = hub;
      hub.failed = (e, caller) => void this.#listFailed(e, caller);
      // a person may have put any view of the View menu in a place of theirs
      hub.inPlace = (command) =>
        this.#ws.registry.menus("view").some((item) => item.command === command && !item.args) ||
        this.#perspectives().some(({ places }) =>
          places.some((p) => p.views.some((view) => placeCommands(view).includes(command))),
        );
      hub.onServed = () => this.#membersChanged();
      const kept = this.kv.get<ViewSnapshot>("views") ?? [];
      hub.expect(kept);
      // An instance that slept, or was closed, may still have a load under way: what it stores then
      // would undo what the one after it stored.
      const own = crypto.randomUUID();
      this.kv.put("views-of", own);
      const save = () => {
        try {
          if (this.kv.get("views-of") === own) this.kv.put("views", hub.snapshot());
        } catch (e) {
          // (nobody waits for it: thrown, it would end the host's process)
          console.warn(`The open views were not stored: ${(e as Error)?.message ?? e}`);
        }
      };
      // Refs and unsaved typing: stored whenever the snapshot may change, a save that covered
      // typing included (it changes no field: the hub's events alone would miss it).
      // Once for all that changes in one go: a click changes ten fields, and the snapshot copies
      // every open view.
      let due = false;
      hub.subscribeSnapshot(() => {
        if (due) return;
        due = true;
        queueMicrotask(() => {
          due = false;
          save();
        });
      });
      // (from now on: what changes while the views open again is stored with those still to come)
      await this.#ready(); // the user's mounts, before the views reopen on them
      this.#ws; // assemble before the first load
      await hub.restore(kept);
      save();
      return hub;
    })();
    return this.#hub;
  }

  #hubNow(): RuntimeViews {
    void this.#views();
    return this.#hubObject as RuntimeViews;
  }

  /** Serves the hub to one subscriber connection; returns the function that stops it. Frames
   * that arrive while the hub reopens wait. */
  serve(port: Port, as?: { user: string; readOnly: boolean; token?: string }): () => void {
    const queued: { data: unknown }[] = [];
    let deliver: ((e: { data: unknown }) => void) | undefined;
    const token = as?.token;
    port.addEventListener("message", (e) => {
      // a frame naming what its user may not read (an action on a hidden file) is not served:
      // it is refused as a command is, naming nothing (#365)
      if (token && !this.#mayReceive(token, e.data))
        return refuseFrame(port, e.data, (id) => this.#shows(id, this.#frameAccess(token)));
      if (deliver) deliver(e);
      else queued.push(e);
    });
    port.start?.();
    if (this.#mounts) void this.#refreshMounts(); // a new connection sees the user's mounts now
    let stop: (() => void) | undefined;
    let stopped = false;
    let gone = false;
    const end = () => {
      stopped = true;
      const last = stop;
      stop = undefined;
      last?.();
    };
    void this.#views().then((hub) => {
      if (stopped) return;
      stop = hub.serve(
        {
          postMessage: (data) => {
            const out = token ? this.#redactFrame(token, data) : data;
            if (out === undefined || gone) return;
            try {
              port.postMessage(out);
            } catch {
              // a page that went away: it is served no more, and the change it was told of goes on
              // for everybody else (a listener that throws would fail the command that made it)
              gone = true;
              end();
            }
          },
          addEventListener: (_: "message", listener: (e: { data: unknown }) => void) => {
            deliver = listener;
            for (const e of queued.splice(0)) listener(e);
          },
          removeEventListener: () => {
            deliver = undefined;
          },
        },
        as,
      );
      if (stopped) end(); // it went away while its first frames were sent
    });
    return end;
  }

  /** What `token`'s user may see, for a view connection's frames: undefined while no rule
   * applies; a refusal (access taken back) sees nothing. */
  #frameAccess(token: string): ((uri: string) => boolean) | undefined {
    try {
      const access = this.#accessOf(this.#callerSubject(token));
      return access && ((uri) => access(uri) !== "hidden");
    } catch {
      return () => false;
    }
  }

  /** A frame to a view connection, without what its user may not read; undefined to drop it (a
   * surface of a hidden resource, an update of one). */
  #redactFrame(token: string, data: string): string | undefined {
    const visible = this.#frameAccess(token);
    if (!visible) return data;
    let frame: unknown;
    try {
      frame = JSON.parse(data);
    } catch {
      return data;
    }
    if (this.#inHidden(frame, visible)) return undefined;
    const out = redact(frame, visible);
    if (out === undefined) return undefined;
    if (out === frame || JSON.stringify(out) === data) return data;
    // a message whose subject is hidden (its surface) goes as a whole, never as a null
    if (frame && typeof frame === "object" && !Array.isArray(frame)) {
      const before = frame as Record<string, unknown>;
      const after = out as Record<string, unknown>;
      if (
        Object.keys(before).some(
          (k) => before[k] && typeof before[k] === "object" && after[k] === null,
        )
      )
        return undefined;
    }
    return JSON.stringify(out);
  }

  /** Whether a frame from a view connection names only what its user may read. */
  #mayReceive(token: string, data: unknown): boolean {
    const visible = this.#frameAccess(token);
    if (!visible) return true;
    let frame: unknown = data;
    try {
      if (typeof data === "string") frame = JSON.parse(data);
    } catch {
      return true;
    }
    return urisIn(frame).every(visible) && !this.#inHidden(frame, visible);
  }

  /** Whether a frame is of a view in a slot of one whose id names what its user may not read: that
   * view is not there for them, nor is what it holds. */
  #inHidden(frame: unknown, visible: (uri: string) => boolean): boolean {
    if (!frame || typeof frame !== "object") return false;
    return Object.values(frame).some((message) => {
      const id = (message as { surfaceId?: unknown } | null)?.surfaceId;
      return typeof id === "string" && !this.#shows(id, visible);
    });
  }

  /** Whether neither view `id` nor any it is in names what is not `visible` (none: all is). */
  #shows(id: string, visible: ((uri: string) => boolean) | undefined): boolean {
    if (!visible) return true;
    const hosts = this.#hubObject?.hostsOf(id) ?? [];
    return [id, ...hosts].every((each) => urisIn(each).every(visible));
  }

  /** The storages pages hold, served over their storage connections. */
  #pageFiles = new PageFilesHub();
  #failedRuns = new FailedRuns();

  /** Lists a failure that reached the person `caller` is, a command's they ran or a view's action,
   * and answers what they are told. None for an agent, nor for one that is no member any more. */
  async #listFailed(e: unknown, caller: string | undefined) {
    if (!caller) return undefined;
    try {
      const { user, level, agent } = this.principal(caller);
      const told = agent === undefined ? await toldOf(e, level === "admin") : undefined;
      if (told) this.#failedRuns.add(user, told);
      return told;
    } catch {
      return undefined;
    }
  }

  /** Serves a connection of `kind` on `port`, as every host does once it admitted it (`as`:
   * `admit`'s answer, none for the in-process tests' own): the view hub (`runtime`), a page's
   * storages (`storage`) or an attached client's events (`events`). `revoked` ends a member's
   * connection when its access is taken back, or its code gives way (`leave`). Returns what stops
   * it. */
  connect(
    kind: ConnectionKind,
    port: Port & FramePort,
    as?: { user: string; readOnly: boolean; token?: string },
    revoked?: () => void,
  ): () => void {
    const stop = this.#connect(kind, this.#counted(port), as, revoked);
    if (!revoked) return stop;
    this.#connections.add(revoked);
    return () => {
      this.#connections.delete(revoked);
      stop();
      // nobody is left: told now, for a timer that waits keeps the host from putting it to sleep
      if (!this.#connections.size && this.#reporting !== undefined) this.#tell();
    };
  }

  /** `port` with the messages that come and go over it counted. */
  #counted<P extends Port & FramePort>(port: P): P {
    port.addEventListener("message", (e: { data: unknown }) => {
      this.#meter.add({ requests: 1, received: weigh(e.data) });
      this.#used();
    });
    const postMessage = (data: unknown, ...more: unknown[]) => {
      this.#meter.add({ sent: weigh(data) });
      (port as { postMessage(...a: unknown[]): void }).postMessage(data, ...more);
    };
    return new Proxy(port, {
      get(_, key) {
        if (key === "postMessage") return postMessage;
        const value = Reflect.get(port, key, port);
        return typeof value === "function" ? value.bind(port) : value;
      },
      set: (_, key, value) => Reflect.set(port, key, value, port),
    });
  }

  /** What closes each connection served. */
  #connections = new Set<() => void>();

  /** This code gives way to another: every connection closes, and its page connects again, to the
   * new code. The supervisor asks before it aborts the facet, for not every host closes an aborted
   * facet's connections: a page would go on with the code that is gone. */
  leave() {
    for (const close of [...this.#connections]) close();
    this.#connections.clear();
  }

  #connect(
    kind: ConnectionKind,
    port: Port & FramePort,
    as?: { user: string; readOnly: boolean; token?: string },
    revoked?: () => void,
  ): () => void {
    if (kind === "storage") {
      const stop = this.serveStorage(port);
      if (as?.token === undefined) return stop;
      const lent = {
        user: as.user,
        token: as.token,
        close: () => {
          end();
          revoked?.();
        },
      };
      const end = () => {
        this.#lenders.delete(lent);
        stop();
      };
      this.#lenders.add(lent);
      return end;
    }
    if (kind === "events")
      return this.serveEvents(
        port,
        as?.token === undefined ? undefined : { user: as.user, token: as.token },
        revoked,
      );
    const stop = this.serve(port, as);
    if (as?.token === undefined) return stop;
    const viewer = {
      user: as.user,
      readOnly: as.readOnly,
      token: as.token,
      close: () => {
        end();
        revoked?.();
      },
    };
    const end = () => {
      this.#viewers.delete(viewer);
      stop();
    };
    this.#viewers.add(viewer);
    return end;
  }

  /** Serves one page's storage connection (page-files.ts); returns what stops it. */
  serveStorage(port: FramePort): () => void {
    return this.#pageFiles.serve(port);
  }

  /** Whether an events connection may learn that `uri` changed: not when it is hidden from its
   * user, as the rules stand now. A token that expired since it connected takes nothing from a
   * member (`#levelNow`): they, and the agent it was for, are then asked about by name. */
  #hears({ user, token, agent }: EventsConnection, uri: string): boolean {
    if (user === undefined || token === undefined) return true; // in process, unchecked
    try {
      let subject: Subject;
      try {
        subject = this.#callerSubject(token);
      } catch (e) {
        if (!this.#expired(token)) throw e;
        subject = this.#subject(user, this.#teamsOf(user), this.config, agent);
      }
      return this.#accessOf(subject)?.(uri) !== "hidden";
    } catch (e) {
      if (e instanceof AuthError) return false;
      throw e;
    }
  }

  /** Serves one attached client's events connection: each `RuntimeEvent`, a JSON frame. `as`:
   * whom `admit` let in (its token is checked again when access is taken back); `close`: how to
   * close the connection then. Returns what stops it. Frames from the client are ignored. */
  serveEvents(
    port: { postMessage(data: string): void },
    as?: { user: string; token: string },
    close?: () => void,
  ): () => void {
    const send = (event: RuntimeEvent) => {
      try {
        port.postMessage(JSON.stringify(event));
      } catch {
        this.#events.delete(send); // a closed connection
      }
    };
    const agent = as && verifyToken(as.token, this.#env.AUTH_PUBLIC_KEY).agent;
    this.#events.set(send, { user: as?.user, token: as?.token, agent, close });
    return () => void this.#events.delete(send);
  }

  /** The level of the member behind an open connection, as things stand; throws the refusal of one
   * who may not be here any more. A token that expired since it connected takes nothing from a
   * member: their level then speaks for it. */
  #levelNow(token: string, user: string, kind: "view" | "events" | "storage"): Level | undefined {
    try {
      const { user: name, teams } = this.#authorize(token, this.config.id, kind, "read");
      const { owner, access = {} } = this.config;
      return memberLevel({ user: name, teams }, owner, access);
    } catch (e) {
      if (!(e instanceof AuthError)) throw e;
      if (!this.#expired(token)) throw e;
      return this.member(user).level;
    }
  }

  /** Whether a token admitted earlier is refused now only because its time is over. */
  #expired(token: string): boolean {
    try {
      verifyToken(token, this.#env.AUTH_PUBLIC_KEY);
      return false;
    } catch {
      return true; // its signature held when it connected
    }
  }

  /** Access changed: the connections of those who may not be here any more are closed, the storages
   * of those who are no admins any more, and the view connections of those who read only and now write, or the reverse (their
   * pages connect again, under the new level). */
  #recheckConnections(): void {
    for (const { user, readOnly, token, close } of [...this.#viewers]) {
      try {
        if ((this.#levelNow(token, user, "view") === "read") === readOnly) continue;
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
      }
      try {
        close();
      } catch {
        // already closed
      }
    }
    for (const { user, token, close } of [...this.#lenders]) {
      try {
        if (this.#levelNow(token, user, "storage") === "admin") continue;
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
      }
      try {
        close();
      } catch {
        // already closed
      }
    }
    for (const [send, { user, token, close }] of this.#events) {
      if (user === undefined || token === undefined) continue; // in process, unchecked (the tests' own `connect`)
      try {
        this.#levelNow(token, user, "events");
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
        this.#events.delete(send);
        try {
          close?.();
        } catch {
          // already closed
        }
      }
    }
  }

  /** What a client builds its Workspace from (@statewalker/core.sdk's `attachWorkspace`): the
   * projects, the registry's providers and commands as data, the client halves. */
  async attach() {
    await this.#ready();
    return snapshotOf(this.#ws.registry, {
      id: this.config.id,
      mounts: this.#allMounts(),
      clients: await this.clientModules(),
    });
  }

  /** The surfaces the hub serves (for logs and checks). */
  async views() {
    return (await this.#views()).snapshot();
  }

  /** A fragment's link to its instance, or to its instance keyed `key` (core.sdk instances.ts).
   * With a caller, the envelope names the principal this runtime verified (the instance trusts
   * it: only the host routes to it). */
  #link(runtimeId: string, fragmentId: string) {
    return (method: string, args: unknown[], caller?: string, key?: string) => {
      if (!this.links[fragmentId]) this.#instance(fragmentId);
      this.links[fragmentId] = (this.links[fragmentId] ?? 0) + 1;
      const envelope: Envelope = { appRuntime: runtimeId };
      if (caller) {
        const s = this.#callerSubject(caller);
        Object.assign(envelope, {
          principal: s.user,
          teams: s.teams,
          role: roleOf(reachOf(s)),
          ...(s.agent !== undefined ? { agent: s.agent } : {}),
        });
      }
      const used = () => this.#used(key === undefined ? fragmentId : `${fragmentId}:${key}`);
      used();
      const answer = this.#env.FRAGMENT.getByName(instanceName(runtimeId, fragmentId, key)).call(
        "invoke",
        [
          ...[runtimeId, fragmentId, method, args, envelope],
          ...(key !== undefined || this.#room ? [key] : []),
          ...(this.#room ? [this.#room] : []),
        ] as Parameters<FragmentCell["invoke"]>,
      );
      // once more at its end: a report made meanwhile saw the size before what the call wrote
      void answer.then(used, used);
      return answer;
    };
  }

  #known(id: string) {
    if (!this.#catalog.fragments.has(id) && !this.#catalog.features.has(id))
      throw new Error(`No fragment or feature "${id}"`);
  }

  /** Whether the configuration includes `id` (a feature, or a fragment not only required). */
  #includes(config: RuntimeConfig, id: string) {
    const r = this.#resolve(config);
    return r.features.includes(id) || r.included.includes(id);
  }

  /** Adds a fragment or a feature (with everything it includes). One the user had excluded comes
   * back; one only required becomes the user's own, so it stays when nothing requires it. */
  /** Records that this runtime has an instance of `fragmentId`: what its removal deletes. */
  #instance(fragmentId: string) {
    const instances = this.kv.get<string[]>("instances") ?? [];
    if (!instances.includes(fragmentId)) this.kv.put("instances", [...instances, fragmentId]);
  }

  /** Installs a fragment or a feature, or several fragments as one change (on a supervised host,
   * those of the archive store need one new code: one repository version). */
  async install(id: string | string[]) {
    if (Array.isArray(id)) return this.#installAll(id);
    // the newest archive of `id` the owner uploaded to the host's store, if any
    // (statewalker-root#980); recorded as used before the configuration changes, and released
    // again if it doesn't. Every await comes first: the configuration is then read, changed and
    // committed with none between, so a concurrent change is never overwritten.
    const store = this.#store();
    const { owner, id: runtime } = this.config;
    const archived = store
      ? ((await store.call("latest", [owner, id])) as ArchiveEntry | undefined)
      : undefined;
    if (archived) await this.#loadable();
    if (archived && !this.#catalog.fragments.has(id) && !this.#catalog.features.has(id)) {
      if (!this.#repository)
        throw new Error(
          `"${id}" is in the archive store, but this host runs only its compiled-in fragments: loading it needs a runtime supervisor (core.host.workerd runtimeSupervisor)`,
        );
      return this.#installLoaded([archived]);
    }
    if (store && archived) await store.call("use", [owner, runtime, id, archived.hash]);
    let changed = false;
    let result: string[];
    try {
      const { fragments, committed } = this.#installNow(id, archived);
      changed = committed;
      result = fragments;
    } finally {
      // not recorded (refused, or already installed as it was): the use goes, unless it is the
      // archive the runtime already had
      if (store && archived && !changed && this.config.resolved?.[id]?.archive !== archived.hash)
        await store.call("release", [owner, runtime, id, archived.hash]);
    }
    // a compiled-in fragment installed from an archive runs the archive's code from now on
    if (changed && archived) await this.#reload();
    return result;
  }

  /** Refuses code from the archive store where the host loads none, or not this owner's. Every way
   * to run an archive asks it, those that put one in the place of a compiled-in fragment too. */
  async #loadable() {
    if (this.#repository?.off) throw new Error(INSTALLS_OFF);
    if (!(await this.trusts())) throw new AuthError(403, UNTRUSTED);
  }

  /** Installs `ids`: those found only in the archive store as one change, the others one by one. */
  async #installAll(ids: string[]) {
    if (!ids.every((id) => typeof id === "string"))
      throw new BadRequest("install: ids are strings");
    const store = this.#store();
    const { owner } = this.config;
    const loaded: ArchiveEntry[] = [];
    const others: string[] = [];
    for (const id of new Set(ids)) {
      const archived = store
        ? ((await store.call("latest", [owner, id])) as ArchiveEntry | undefined)
        : undefined;
      if (archived && !this.#catalog.fragments.has(id) && !this.#catalog.features.has(id))
        loaded.push(archived);
      else others.push(id);
    }
    if (loaded.length && !this.#repository)
      throw new Error(
        `"${loaded.map((a) => a.id).join('", "')}" are in the archive store, but this host runs only its compiled-in fragments: loading them needs a runtime supervisor (core.host.workerd runtimeSupervisor)`,
      );
    let fragments = this.fragmentIds();
    for (const id of others) fragments = await this.install(id);
    return loaded.length ? this.#installLoaded(loaded) : fragments;
  }

  /** Installs fragments found only in the archive store, on a supervised host: their code is not
   * in this runtime's yet, so the change waits for the next code (`settle`), which the supervisor
   * starts once this call returns. Several are one change: one repository version. `newer`: they
   * are newer builds of what is installed, so a change that still waits becomes a change to these:
   * two builds in a row, and the last one runs. */
  async #installLoaded(
    archives: (ArchiveEntry & Pick<ResolvedFragment, "origin" | "data" | "brought">)[],
    newer = false,
  ) {
    const store = this.#store();
    const { owner, id: runtime } = this.config;
    await this.#loadable();
    /** The change that waits, and the configuration to change. */
    const latest = () => {
      const waits = this.kv.get<PendingChange>("pending");
      const follows = (a: (typeof archives)[number]) => {
        const its = waits?.config.resolved?.[a.id]?.origin;
        return its?.development && its.repository === a.origin?.repository;
      };
      if (waits && !(newer && archives.every(follows)))
        throw new Error(`${runtime}: a change of its fragments is applying`);
      return { waits, config: waits?.config ?? this.config };
    };
    const before = latest().config;
    const blocked = (config: RuntimeConfig) =>
      archives.filter((a) => config.consent?.[a.id] === "block");
    const refuse = (config: RuntimeConfig) => {
      const ids = blocked(config).map((a) => a.id);
      if (ids.length) throw new AuthError(403, `"${ids.join('", "')}" is blocked in ${runtime}`);
    };
    refuse(before);
    // those already installed as they are stay
    const todo = archives.filter(
      (a) => before.resolved?.[a.id]?.archive !== a.hash || !this.#includes(before, a.id),
    );
    // but come from where the owner says now: a development build may be what a stable version is
    const moved = (config: RuntimeConfig) => {
      const resolved = { ...config.resolved };
      for (const { id, origin } of archives.filter((a) => !todo.includes(a)))
        if (origin) resolved[id] = { ...(resolved[id] as ResolvedFragment), origin };
      return { ...config, resolved };
    };
    if (!todo.length) {
      const { waits, config } = latest();
      if (waits) this.kv.put("pending", { ...waits, config: moved(config) });
      else this.kv.put("config", moved(config));
      return this.fragmentIds();
    }
    // one it had before its last update is used already
    const held = (a: ArchiveEntry) => this.config.resolved?.[a.id]?.previous?.archive === a.hash;
    const used: UsedArchive[] = [];
    try {
      for (const a of todo) {
        await store?.call("use", [owner, runtime, a.id, a.hash]);
        if (!held(a)) used.push(usedArchive(a.id, { ...a, archive: a.hash }));
      }
      // read again after the awaits, and written with none between (see install): another
      // change may have started meanwhile
      refuse(latest().config);
    } catch (e) {
      await this.#releaseAll(owner, used);
      throw e;
    }
    const { waits, config: from } = latest();
    const config = structuredClone(moved(from));
    const release: PendingChange["release"] = [...(waits?.release ?? [])];
    const revert: PendingChange["revert"] = [...(waits?.revert ?? [])];
    for (const a of todo) {
      this.#dropProposal(a.id);
      config.overlay.exclude = config.overlay.exclude.filter((x) => x !== a.id);
      if (!config.overlay.add.includes(a.id)) config.overlay.add.push(a.id);
      // the owner installing a fragment is the consent Ask waits for
      config.consent = { ...config.consent, [a.id]: "allow" };
      const { previous, ...before }: Partial<ResolvedFragment> = config.resolved?.[a.id] ?? {};
      const next: ResolvedFragment = {
        version: a.version,
        archive: a.hash,
        ...(a.origin ? { origin: a.origin } : {}),
        ...(a.data ? { data: a.data } : {}),
        // an update, a rollback and a new build leave that as it is
        ...((before.archive ? before.brought : a.brought) ? { brought: true } : {}),
      };
      if (before.archive !== a.hash) {
        // what an owner uploaded is theirs to upload again; a release's is kept for a rollback, and
        // stays while development builds come and go
        const kept = before.origin?.development
          ? previous
          : a.origin && before.archive
            ? (before as ResolvedFragment)
            : undefined;
        if (kept && kept.archive !== a.hash) next.previous = kept;
        for (const old of [before as ResolvedFragment, previous])
          if (old?.archive && old.archive !== next.previous?.archive && old.archive !== a.hash)
            release.push(usedArchive(a.id, old));
      } else if (previous) next.previous = previous;
      config.resolved = { ...config.resolved, [a.id]: next };
    }
    const isIn = ({ resolved = {} }: RuntimeConfig, { id, archive }: UsedArchive) =>
      [resolved[id], resolved[id]?.previous].some((r) => r?.archive === archive);
    revert.push(...used);
    await this.#pend({
      config,
      from: waits ? waits.from : this.config,
      release: release.filter((a) => !isIn(config, a)),
      revert: revert.filter((a) => !isIn(this.config, a)),
      ...(waits ? { over: [...(waits.over ?? []).slice(-3), waits.config.resolved ?? {}] } : {}),
    });
    // its fragments once the new code applies the change (`settle`), which may add those they require
    const now = this.fragmentIds();
    return [...now, ...todo.map((a) => a.id).filter((id) => !now.includes(id))];
  }

  /** Records `change` to apply on the runtime's next code, and asks the supervisor for it. */
  async #pend(change: PendingChange) {
    const before = this.kv.get<PendingChange>("pending");
    this.kv.put("pending", change);
    this.kv.delete("failed");
    try {
      await this.#askFor(change.config);
    } catch (e) {
      if (before) this.kv.put("pending", before);
      else this.kv.delete("pending");
      const kept = before?.revert.map((a) => a.archive) ?? [];
      await this.#releaseAll(
        change.config.owner,
        change.revert.filter((a) => !kept.includes(a.archive)),
      );
      throw e;
    }
  }

  /** Who loads this runtime's code: a supervised runtime's supervisor answers in its place
   * (core.host.workerd `runtimeSupervisor`: the code id it runs, the dynamic workers it holds); an
   * unsupervised one runs its host's compiled-in catalog. */
  supervision(): { supervised: boolean } {
    return { supervised: false };
  }

  /** The runtime's repository changed: on a supervised host, its code follows. */
  async #reload() {
    await this.#askFor(this.config);
  }

  /** Asks the supervisor for the code of `config`. It starts once the call that asked returns; the
   * one a view's action asked for, once no action runs. */
  async #askFor({ owner, resolved }: RuntimeConfig) {
    const supervisor = this.#repository;
    if (!supervisor) return;
    this.#resumed = true;
    const views = this.#hubObject;
    await supervisor.reload({ owner, resolved: resolved ?? {} }, !!views?.acting);
    void (async () => {
      await views?.idle();
      await new Promise((sent) => setTimeout(sent, 100)); // the action's answer, to its page
      await supervisor.apply();
    })().catch(() => {}); // the end of a call starts it, or the next wake asks again
  }

  /** Records why the change that waited did not apply: whoever asked in a view's action is gone. */
  #failed(e: unknown): unknown {
    this.kv.put("failed", e instanceof Error ? e.message : String(e));
    return e;
  }

  async #releaseAll(owner: string, archives: UsedArchive[]) {
    const store = this.#store();
    for (const { id, archive, drop } of archives) {
      await store?.call("release", [owner, this.config.id, id, archive]);
      // refused while another runtime of the owner uses it
      if (drop) await store?.call("remove", [owner, id, archive]).catch(() => {});
    }
  }

  /**
   * Applies the change that waited for this code (`#pend`), on a supervised host: the supervisor
   * calls it once the runtime runs on the code of its new repository version (`running`, the
   * repository that code holds; a change for another one is dropped). Answers the
   * runtime's fragments, or undefined when nothing waited. When the configuration doesn't fit
   * (a fragment's requirements), nothing changes: the archive's use is released, the supervisor
   * is asked to go back to the code of the runtime's repository, and the error is thrown.
   */
  async settle(running?: Repository): Promise<string[] | undefined> {
    this.#resumed = true;
    try {
      return await this.#settlePending(running);
    } finally {
      await this.#releaseLeaving(running);
    }
  }

  /** Takes what this runtime stored while it ran in its object itself, before its application had a
   * supervisor; the supervisor gives it once, before any other call. A runtime that is here already
   * keeps its own. */
  adopt(tables: StoredTable[]) {
    if (!this.kv.get("config")) putTables(this.#storage, tables);
  }

  /** Releases the archives of what was removed, once the runtime's code (`running`) does without
   * them: until then the supervisor may have to load them again. Never throws: what is left stays
   * for the next code. */
  async #releaseLeaving(running?: Repository) {
    const leaving = this.kv.get<UsedArchive[]>("leaving");
    if (!leaving) return;
    const { owner, resolved = {} } = this.config;
    const has = (r: ResolvedFragment | undefined, archive: string) =>
      r?.archive === archive || r?.previous?.archive === archive;
    const gone: UsedArchive[] = [];
    for (const a of leaving) {
      if (has(running?.resolved[a.id], a.archive)) continue;
      try {
        // installed again meanwhile: it is in use
        if (!has(resolved[a.id], a.archive)) await this.#releaseAll(owner, [a]);
        gone.push(a);
      } catch (e) {
        console.warn(`${this.config.id}: ${a.id}@${a.archive} was not released:`, e);
      }
    }
    const same = (a: UsedArchive) => (b: UsedArchive) => a.id === b.id && a.archive === b.archive;
    const left = (this.kv.get<UsedArchive[]>("leaving") ?? []).filter((a) => !gone.some(same(a)));
    if (left.length) this.kv.put("leaving", left);
    else this.kv.delete("leaving");
  }

  async #settlePending(running?: Repository): Promise<string[] | undefined> {
    const pending = this.kv.get<PendingChange>("pending");
    if (!pending) return undefined;
    const runs = running && (await repositoryVersion(running.resolved));
    const over = await Promise.all((pending.over ?? []).map(repositoryVersion));
    // the code of the change it took the place of, which was starting already: its own is next, and
    // asked for once, as it may not load
    if (
      runs &&
      runs !== (await repositoryVersion(pending.config.resolved ?? {})) &&
      over.includes(runs)
    ) {
      this.kv.put("pending", { ...pending, over: undefined });
      await this.#askFor(pending.config);
      return undefined;
    }
    this.kv.delete("pending");
    // the supervisor runs other code than the change needs (its code did not load, and the
    // supervisor went back): the change is dropped
    if (runs && runs !== (await repositoryVersion(pending.config.resolved ?? {}))) {
      await this.#releaseAll(pending.config.owner, pending.revert);
      // the code it went back to may be that of a change this one replaced; and the supervisor would
      // try the code that did not load again
      await this.#reload();
      throw this.#failed(
        new Error(`${this.config.id}: its new code did not load; the change is not applied`),
      );
    }
    try {
      const { from, config: to } = pending;
      const refused = Object.keys(to.resolved ?? {}).filter(
        (id) => this.config.consent?.[id] === "block" && !this.config.resolved?.[id],
      );
      if (refused.length)
        throw new AuthError(403, `"${refused.join('", "')}" is blocked in ${this.config.id}`);
      // (none where the release before this one stored it: only its fragments then)
      this.#commit(changedNow(from ?? this.config, to, this.config));
    } catch (e) {
      await this.#releaseAll(pending.config.owner, pending.revert);
      await this.#reload();
      throw this.#failed(e);
    }
    await this.#releaseAll(pending.config.owner, pending.release);
    // a fragment removed while the change waited stays out: the runtime's own code is another one
    const { resolved = {} } = this.config;
    if (runs && runs !== (await repositoryVersion(resolved))) {
      const unused = pending.revert.filter(
        ({ id, archive }) =>
          ![resolved[id], resolved[id]?.previous].some((r) => r?.archive === archive),
      );
      this.kv.put("leaving", [...(this.kv.get<UsedArchive[]>("leaving") ?? []), ...unused]);
      await this.#reload();
    }
    return this.fragmentIds();
  }

  /** `install`'s change of the configuration, with no await: `archived` is the store's archive
   * it resolves to, if any. `committed` is false when nothing changed (already installed). */
  #installNow(id: string, archived?: ArchiveEntry) {
    this.#known(id);
    this.#dropProposal(id);
    const config = structuredClone(this.config);
    if (config.consent?.[id] === "block")
      throw new AuthError(403, `"${id}" is blocked in ${config.id}`);
    if (this.#includes(config, id))
      return { fragments: this.fragmentIds(config), committed: false };
    config.overlay.exclude = config.overlay.exclude.filter((x) => x !== id);
    // a sidecar comes back with its main fragment; any other is added
    if (!this.#includes(config, id) && !this.sidecarIds(config).includes(id))
      config.overlay.add.push(id);
    // a fragment blocked here does not come in through a feature either
    const blocked = this.fragmentIds(config).filter((f) => config.consent?.[f] === "block");
    if (blocked.length)
      throw new AuthError(403, `"${blocked.join('", "')}" is blocked in ${config.id}`);
    // the owner installing a fragment is the consent Ask waits for
    if (this.#catalog.fragments.has(id)) config.consent = { ...config.consent, [id]: "allow" };
    if (archived)
      config.resolved = {
        ...config.resolved,
        [id]: { version: archived.version, archive: archived.hash },
      };
    this.#commit(config);
    return { fragments: this.fragmentIds(config), committed: true };
  }

  /** Moves fragment `id`, installed from the archive store, to another of its archives: `hash`,
   * or the newest by version. The instance's data stays; its store usage moves. */
  async upgradeFragment(id: string, hash?: string) {
    const store = this.#store();
    if (!store) throw new Error("This host has no archive store");
    const { owner, id: runtime } = this.config;
    if (!this.config.resolved?.[id])
      throw new Error(`"${id}" is not installed from the archive store here`);
    const entries = (await store.call("list", [owner, id])) as ArchiveEntry[];
    const target = hash ? entries.find((e) => e.hash === hash) : entries.at(-1);
    if (!target) throw new Error(`No archive ${id}@${hash ?? "(any)"} in the store`);
    if (target.hash === this.config.resolved?.[id]?.archive) return this.config.resolved;
    await this.#loadable();
    await store.call("use", [owner, runtime, id, target.hash]);
    // read again after the awaits, and written with none between (see install)
    const config = structuredClone(this.config);
    const current = config.resolved?.[id];
    if (!current || current.archive === target.hash) {
      if (!current) await store.call("release", [owner, runtime, id, target.hash]);
      if (!current) throw new Error(`"${id}" is not installed from the archive store here`);
      return config.resolved;
    }
    config.resolved = {
      ...config.resolved,
      [id]: { version: target.version, archive: target.hash },
    };
    // on a supervised host the new version's code must fit before it is the runtime's
    if (this.#repository) {
      if (this.kv.get("pending")) {
        await store.call("release", [owner, runtime, id, target.hash]);
        throw new Error(`${runtime}: a change of its fragments is applying`);
      }
      await this.#pend({
        config,
        from: this.config,
        release: [{ id, archive: current.archive }],
        revert: [{ id, archive: target.hash }],
      });
      return config.resolved;
    }
    // the same fragments: only the resolved section (and with it the repository version) changes
    this.kv.put("config", config);
    await store.call("release", [owner, runtime, id, current.archive]);
    return config.resolved;
  }

  /** The host's archive store (archive-store.ts), if the host binds one. */
  #store() {
    return this.#env.STORE?.getByName(STORE_OBJECT);
  }

  /** The archives this runtime's owner uploaded to the host's store, with the app runtimes that
   * have each installed. */
  async archives(id?: string) {
    const store = this.#store();
    return store
      ? ((await store.call(
          "list",
          id === undefined ? [this.config.owner] : [this.config.owner, id],
        )) as ArchiveEntry[])
      : [];
  }

  /** Uploads an archive to the host's store (its modules checked against their hashes). */
  async uploadArchive(archive: UploadedArchive) {
    const store = this.#store();
    if (!store) throw new Error("This host has no archive store");
    if (!(await this.trusts())) throw new AuthError(403, UNTRUSTED);
    return store.call("put", [this.config.owner, archive]);
  }

  /** Removes an archive from the host's store; refused while an app runtime has it installed. */
  async removeArchive(id: string, hash: string) {
    const store = this.#store();
    if (!store) throw new Error("This host has no archive store");
    await store.call("remove", [this.config.owner, id, hash]);
  }

  /** Removes a fragment or a feature: one the overlay added leaves it; any other is excluded, so
   * a later application version does not bring it back either. A fragment still required is
   * refused. The instances' data is kept (ADR fragment-lifecycle), unless `deleteData`: then the
   * instances of the fragments that left are purged, and a later install starts empty (T4). The
   * person's confirmation is the caller's: this is an admin operation. */
  async remove(id: string, options: { deleteData?: boolean; along?: string[] } = {}) {
    this.#known(id);
    // what the caller named: the fragment, or the fragments a feature includes itself; never one
    // that leaves only because nothing requires it any more (system.files holds the projects)
    const named = [...this.#named(id), ...(options.along ?? [])];
    const present = this.fragmentIds();
    // already out (removed earlier without its data): only its data is left to delete
    const fragments =
      options.deleteData && !this.#catalog.features.has(id) && !present.includes(id)
        ? present
        : this.#removeFromConfig([id, ...(options.along ?? [])]);
    await this.#releaseLeft(fragments);
    if (options.deleteData) {
      for (const f of named.filter((f) => !fragments.includes(f))) {
        if (!(this.kv.get<string[]>("instances") ?? []).includes(f)) continue;
        await this.#env.FRAGMENT.getByName(`${this.config.id}/${f}`).call("purge", []);
        this.kv.delete(`dataVersion/${f}`);
        // recorded at once, so a failure further on leaves an exact record and a retry finishes
        this.kv.put(
          "instances",
          (this.kv.get<string[]>("instances") ?? []).filter((x) => x !== f),
        );
        delete this.links[f];
      }
    }
    return fragments;
  }

  /** Drops from the resolved section the fragments no longer in `fragments`, and releases their
   * archives in the store: the repository version follows (statewalker-root#980). */
  async #releaseLeft(fragments: string[]) {
    const config = this.config;
    const left = Object.keys(config.resolved ?? {}).filter((f) => !fragments.includes(f));
    if (!left.length) return;
    const resolved = { ...config.resolved };
    for (const f of left) delete resolved[f];
    this.kv.put("config", { ...config, resolved });
    // after the write: a failed release leaves an archive marked used (removing it is refused),
    // never one in use unmarked
    const archives = left.flatMap((f) => archivesOf(f, config.resolved?.[f]));
    if (!this.#repository) return this.#releaseAll(config.owner, archives);
    // the runtime's code follows its repository (a supervised host), and holds them until then
    this.kv.put("leaving", [...(this.kv.get<UsedArchive[]>("leaving") ?? []), ...archives]);
    await this.#reload();
  }

  /** The fragments `id` names: itself, or a feature's own includes (its features' too). */
  #named(id: string, seen = new Set<string>()): string[] {
    if (seen.has(id)) return [];
    seen.add(id);
    const feature = this.#catalog.features.get(id);
    return feature ? feature.includes.flatMap((x) => this.#named(x, seen)) : [id];
  }

  #removeFromConfig(ids: string[]) {
    const config = structuredClone(this.config);
    for (const id of ids) {
      const added = config.overlay.add.includes(id);
      config.overlay.add = config.overlay.add.filter((x) => x !== id);
      if (
        (!added || this.#includes(config, id) || this.sidecarIds(config).includes(id)) &&
        !config.overlay.exclude.includes(id)
      )
        config.overlay.exclude.push(id);
      const required = this.#resolve(config).required.get(id);
      if (required) throw new Error(`Fragment "${id}" is required by "${required.join('", "')}"`);
    }
    this.#commit(config);
    return this.fragmentIds(config);
  }

  /** Accepts the newest version of the application the host has: the same overlay over its new
   * baseline, so its new features come in unless excluded. Wakes the fragments anew (#commit). */
  upgrade() {
    const config = structuredClone(this.config);
    const from = config.application.version;
    const newest = this.#catalog.applications.get(config.application.id);
    if (!newest || compareVersions(newest.version, from) <= 0) return { from, to: from };
    config.application = { id: newest.id, version: newest.version };
    this.#commit(config);
    return { from, to: newest.version };
  }

  // ---- proposals to install (ADR projects-natures-builders-and-history 10) -------------------

  /** Records `ids` as proposed to the owner (`RuntimeApi.proposeInstall`): those the catalog has
   * as fragments, not installed, not blocked. A pending proposal gains the reason. Installs
   * nothing; returns the ids newly proposed. */
  proposeInstall(ids: string[], caller?: string, reason?: string): string[] {
    const config = this.config;
    const present = new Set([...this.fragmentIds(config), ...this.sidecarIds(config)]);
    const proposals = this.#proposals();
    const by = caller ? this.#callerSubject(caller).user : undefined;
    const added: string[] = [];
    for (const id of new Set(ids)) {
      const fragment = this.#catalog.fragments.get(id);
      if (!fragment || fragment.sidecarOf || present.has(id) || config.consent?.[id] === "block")
        continue;
      const pending = proposals.find((p) => p.id === id);
      if (pending) {
        if (reason && !pending.reasons.includes(reason)) pending.reasons.push(reason);
        continue;
      }
      proposals.push({
        id,
        reasons: reason ? [reason] : [],
        ...(by ? { by } : {}),
        at: Date.now(),
      });
      added.push(id);
    }
    this.kv.put("proposals", proposals);
    return added;
  }

  #proposals(): InstallProposal[] {
    return this.kv.get<InstallProposal[]>("proposals") ?? [];
  }

  #dropProposal(id: string) {
    const proposals = this.#proposals();
    if (proposals.some((p) => p.id === id))
      this.kv.put(
        "proposals",
        proposals.filter((p) => p.id !== id),
      );
  }

  // ---- instance events ----------------------------------------------------------------------

  /** An event a fragment's instance sent (`ServerContext.emit`): to its runtime half's
   * listeners (`f.on`), in the workspace assembled now. A listener that throws is logged. */
  async instanceEvent(fragmentId: string, event: unknown) {
    await this.#ready();
    this.#used(fragmentId);
    this.#ws; // assembled: its listeners registered
    for (const listener of [...(this.#active?.listeners.get(fragmentId) ?? [])])
      try {
        listener(event);
      } catch (e) {
        console.error(`${fragmentId}: an instance event's listener failed:`, e);
      }
  }

  /** The archive this runtime installed for fragment `fragmentId` from the host's store (its
   * resolved section), with the store's scope (the runtime's owner); null when the fragment runs
   * the host's compiled-in code, or when the runtime has no configuration. Internal: the fragment
   * supervisor asks it on each call, so an
   * upgrade reaches the instance's next call (statewalker/statewalker-root#981). */
  resolvedOf(fragmentId: string): { owner: string; archive: string } | null {
    // read as stored: a runtime not created (or purged) has installed nothing
    const config = this.kv.get<RuntimeConfig>("config");
    const archive = config?.resolved?.[fragmentId]?.archive;
    return config && archive ? { owner: config.owner, archive } : null;
  }

  /** A call back from a Durable Object class of fragment `fragmentId` (`bindings.objects`,
   * statewalker/statewalker-root#942): its runtime half's answer (`f.answer`), in the workspace
   * assembled now. Internal: only the Worker's own objects reach it. */
  async objectCall(fragmentId: string, op: string, args: unknown[] = []) {
    await this.#ready();
    this.#ws; // assembled: its answers registered
    const handler = this.#active?.answers.get(fragmentId);
    if (!handler) throw new Error(`${fragmentId} answers no calls back here`);
    return await handler(String(op), Array.isArray(args) ? args : []);
  }

  // ---- jobs (statewalker/statewalker-root#880; jobs.ts) ------------------------------------------

  get #jobs(): JobIndex {
    this.#jobIndex ??= new JobIndex(this.#storage.sql);
    return this.#jobIndex;
  }

  /** A job's own record, as its fragment's instance keeps it (`jobRead`, the inbound path a host
   * pins to that instance): what the index takes, never what the caller of the index says. */
  async #jobRecord(fragment: string, id: string) {
    return this.#env.FRAGMENT.getByName(`${this.config.id}/${fragment}`).call("jobRead", [
      this.config.id,
      fragment,
      "",
      String(id),
      Number.MAX_SAFE_INTEGER,
      false,
    ]);
  }

  /** A fragment's instance started job `id` (`ctx.jobs`): it joins the index, queued, as that
   * instance recorded it. Refused for a fragment this runtime does not run, a Workflow it does not
   * declare, or an id its instance never started (on Cloudflare, a fragment Worker's binding back
   * reaches this with any runtime's name: statewalker-platform#445, gate pass 1). For a server half
   * loaded at run time, the job's record is enough: the catalog here holds the runtime half alone,
   * and the instance's facet checked the Workflow (statewalker/statewalker-root#983). */
  async jobStarted(fragment: string, id: string) {
    await this.#ready();
    this.#ws; // assembled: the index's listeners (system.jobs) hear it
    if (typeof fragment !== "string" || !this.fragmentIds().includes(fragment))
      throw new Error(`No fragment "${String(fragment)}" runs jobs in ${this.config.id}`);
    const { job, loaded } = await this.#jobRecord(fragment, id);
    const declared =
      loaded ||
      this.#catalog.fragments
        .get(fragment)
        ?.bindings?.workflows?.some((w) => w.name === job?.workflow);
    if (!job || !declared) throw new Error(`"${fragment}" started no job ${String(id)}`);
    this.#jobs.record({ id: String(id), fragment, ...job });
  }

  /** A job's run reported through its fragment's instance: the index reads where it stands back
   * from that instance. An id the index does not hold is ignored. */
  async jobUpdate(id: string) {
    await this.#ready();
    this.#ws;
    const known = this.#jobs.get(String(id));
    if (!known) return;
    this.#used(known.fragment);
    const { status, progress, error, waitsOn } = await this.#jobRecord(known.fragment, known.id);
    this.#jobs.update(known.id, {
      ...(status ? { status } : {}),
      waitsOn: waitsOn ?? null,
      ...(progress ? { progress } : {}),
      ...(error !== undefined ? { error } : {}),
      logged: true,
    });
  }

  /** A step of job `id`'s run calls its fragment's runtime step `method` (`Fragment.steps`,
   * statewalker/statewalker-root#882), through that fragment's instance: run on the workspace
   * assembled now, as its starter (the runtime itself for a job of its own), told the job. Refused for a job the index does not
   * hold, of another fragment, or that has ended, and for a step the fragment does not have. A
   * member's job runs as them: `scope.caller` is a handle of theirs for this step alone (a command
   * run for it is refused: it holds no token), and a starter no longer a member is refused. */
  async jobStep(fragment: string, id: string, method: string, args: unknown[] = []) {
    await this.#ready();
    const workspace = this.#ws;
    const job = this.#jobs.get(String(id));
    if (!job || job.fragment !== fragment)
      throw new Error(`No job ${String(id)} of "${String(fragment)}" in ${this.config.id}`);
    if (job.ended !== undefined) throw new Error(`Job ${job.id} has ended`);
    const steps = this.#catalog.fragments.get(fragment)?.steps;
    const fn = Object.hasOwn(steps ?? {}, String(method)) ? steps?.[String(method)] : undefined;
    if (typeof fn !== "function" || !this.fragmentIds().includes(fragment))
      throw new Error(`"${fragment}" has no runtime step "${String(method)}"`);
    // a job a member started acts as them (statewalker/statewalker-root#880, #882): the step's
    // caller is their handle, so what it reads and writes is guarded as theirs (or as their
    // agent's), their teams the latest the runtime knows; a starter no longer a member is refused
    let caller: string | undefined;
    if (job.starter) {
      this.#subject(job.starter, this.#teamsOf(job.starter), this.config, job.agent);
      caller = `job-step:${crypto.randomUUID()}`;
      this.#stepCallers.set(caller, {
        user: job.starter,
        ...(job.agent !== undefined ? { agent: job.agent } : {}),
      });
    }
    try {
      return await fn(
        {
          workspace,
          runtime: this.#runtime,
          ...(caller ? { caller } : {}),
          job: { id: job.id, starter: job.starter, ...(job.agent ? { agent: job.agent } : {}) },
        },
        ...(Array.isArray(args) ? args : []),
      );
    } finally {
      if (caller) this.#stepCallers.delete(caller);
    }
  }

  /** Who acts on a job: undefined for the runtime's own work. */
  #jobCaller(caller: string | undefined): JobCaller | undefined {
    return caller ? this.principal(caller) : undefined;
  }

  /** A job the caller sees, or a 404 as for a missing one. */
  #jobFor(id: string, who: JobCaller | undefined) {
    const job = this.#jobs.get(String(id));
    if (!job || !seesJob(job, who)) throw new AuthError(404, `No job ${id}`, who?.user);
    return job;
  }

  /** The `Jobs` adapter: the index as a caller sees it, with the jobs fragments provide
   * (`JobSources`, one set per assembled workspace: a replaced one's sources go with it). */
  #jobsApi(): JobsApi {
    const instance = (fragment: string) =>
      this.#env.FRAGMENT.getByName(`${this.config.id}/${fragment}`);
    const sources = new JobSources();
    return {
      list: async (o) => {
        const who = this.#jobCaller(o?.caller);
        const own = await sources.list(o?.caller, who);
        return [...this.#jobs.all().filter((job) => seesJob(job, who)), ...own].sort(
          (a, b) => b.created - a.created,
        );
      },
      get: async (id, o) => {
        if (sources.has(id))
          return sources.get(id, o?.caller, this.#jobCaller(o?.caller), Number(o?.since ?? 0));
        let job = this.#jobFor(id, this.#jobCaller(o?.caller));
        const ended = job.ended !== undefined;
        const kept = await instance(job.fragment).call("jobRead", [
          this.config.id,
          job.fragment,
          job.workflow,
          job.id,
          Number(o?.since ?? 0),
          !ended,
        ]);
        // an instance the engine ended without its run telling (terminated elsewhere, a run that
        // failed to report): the index catches up
        const engine = kept.engine?.status;
        if (!ended && engine && ["complete", "errored", "terminated"].includes(engine)) {
          const error = kept.engine?.error;
          job =
            this.#jobs.update(job.id, {
              status:
                engine === "terminated"
                  ? "cancelled"
                  : engine === "complete"
                    ? "complete"
                    : "errored",
              ...(engine === "errored" && error
                ? { error: typeof error === "string" ? error : error.message }
                : {}),
            }) ?? job;
        }
        const { engine: _, cancelled: __, error, ...record } = kept;
        return {
          ...job,
          ...((job.error ?? error) ? { error: job.error ?? error } : {}),
          log: record.log,
          stamp: record.stamp,
          ...(job.status === "complete" && record.output !== undefined
            ? { output: record.output }
            : {}),
        };
      },
      cancel: async (id, o) => {
        const who = this.#jobCaller(o?.caller);
        if (sources.has(id)) return sources.cancel(id, o?.caller, who);
        const job = this.#jobFor(id, who);
        if (!cancelsJob(job, who))
          throw new AuthError(403, `${who?.user} may not cancel job ${id}`, who?.user);
        if (job.ended !== undefined) return job;
        this.#jobs.update(job.id, { cancelling: true });
        const done = await instance(job.fragment).call("jobCancel", [
          this.config.id,
          job.fragment,
          job.workflow,
          job.id,
          job.status === "waiting" || job.status === "queued",
        ]);
        if (done === "cancelled") this.#jobs.update(job.id, { status: "cancelled" });
        return this.#jobs.get(job.id) ?? job;
      },
      onChange: (listener) => {
        const offIndex = this.#jobs.onChange(listener);
        const offSources = sources.onChange(listener);
        return () => {
          offIndex();
          offSources();
        };
      },
      // a fragment provides its own jobs only, from its own `start`: never another fragment's
      provide: (source) => {
        const starting = this.#starting;
        if (!starting || String(source?.fragment) !== starting)
          throw new Error(
            starting
              ? `${starting} may provide its own jobs only, not ${String(source?.fragment)}'s`
              : "Jobs are provided from a fragment's start only",
          );
        // under the fragment that starts, not what the source says again
        return sources.provide(source, starting);
      },
    };
  }

  /** The newer application version the host offers, if any. */
  #upgrade(config: RuntimeConfig) {
    const newest = this.#catalog.applications.get(config.application.id);
    return newest && compareVersions(newest.version, config.application.version) > 0
      ? { from: config.application.version, to: newest.version }
      : undefined;
  }

  // ---- visitors ---------------------------------------------------------------------------

  /** A visitor's request to a public address of this runtime (edge/visits.ts): what the fragment
   * that took it answers; undefined when nothing here has that address. */
  async visit(
    name: string,
    { fragment, key }: AddressTarget,
    request: VisitRequest,
  ): Promise<VisitAnswer | undefined> {
    const config = this.kv.get<RuntimeConfig>("config");
    if (!config || config.removed) return undefined;
    await this.#ready();
    const its = this.#ws.registry
      .providers()
      .find((p) => p.id === Visited.id && p.source === fragment);
    return (its?.create(this.#ws) as VisitedApi | undefined)?.visit(name, key, request);
  }

  #addressesApi(): PublicAddressesApi {
    const { ADDRESSES, PUBLIC_ORIGIN } = this.#env;
    const host = () => {
      if (!ADDRESSES) throw new Error("This host has no public addresses");
      return ADDRESSES.getByName(ADDRESSES_OBJECT);
    };
    return {
      url: (name) => (ADDRESSES && PUBLIC_ORIGIN ? publicOrigin(PUBLIC_ORIGIN, name) : undefined),
      take: async (fragment, key, name) => {
        if (!(await this.trusts())) throw new Error(UNTRUSTED);
        return host().call("take", [this.config.id, { fragment, key, name }]);
      },
      free: async (name) => {
        await host().call("free", [this.config.id, name]);
      },
    };
  }

  // ---- removal ----------------------------------------------------------------------------

  /** Hides the runtime (`entry` and `admit` answer 404 but the owner's `restoreRuntime`) and sets
   * the alarm that deletes it when the window closes. `forGood`: the window is
   * closed at once, also one that was open. */
  async removeRuntime(options?: { forGood?: boolean }) {
    const config = this.config;
    const forGood = options?.forGood === true;
    if (config.removed && !forGood) return config.removed;
    const at = Date.now();
    const purgeAt = forGood ? at : at + removalDays(this.#env) * 24 * 60 * 60 * 1000;
    config.removed = { at: new Date(at).toISOString(), purgeAt: new Date(purgeAt).toISOString() };
    this.kv.put("config", config);
    // for good: the alarm is due now. It is the host's, which also lets the code go that runs here
    this.#alarms?.set(purgeAt);
    // whoever has it open is told that it is gone
    this.leave();
    await this.register();
    return config.removed;
  }

  /** The holder of `caller` gives up their own access here; nothing changes for the others. */
  async leaveRuntime(caller: string): Promise<void> {
    const { id, owner, access = {} } = this.config;
    const peer = this.#peerOf.get(caller);
    const who = this.#authorize(caller, id, "share", "read", peer ? { peer } : {});
    const refuse = (why: string) => new AuthError(403, why, who.user);
    if (who.agent !== undefined) throw refuse(`${who.user}'s agent may not leave ${id}`);
    if (who.user === owner) throw refuse(`${owner} owns ${id} and cannot leave it`);
    // among the teams a token acts through, its person's own key is themselves
    const team = who.teams.find(
      (t) => !t.startsWith(KEY_PREFIX) && (t === owner || Object.hasOwn(access, t)),
    );
    if (team) throw refuse(`${who.user} is here through the team "${team}"`);
    await this.share(who.user, null);
    // and what was given to the other keys that are them (people.ts `join`)
    for (const key of who.teams)
      if (key.startsWith(KEY_PREFIX) && Object.hasOwn(this.config.access ?? {}, key))
        await this.share(key, null);
  }

  /** Brings a removed runtime back while its window is open. */
  async restoreRuntime() {
    const config = this.config;
    if (!config.removed) return config;
    if (Date.now() >= Date.parse(config.removed.purgeAt))
      throw new Error(`App runtime ${config.id}: the removal window has closed`);
    delete config.removed;
    this.kv.put("config", config);
    this.#alarms?.delete();
    await this.register();
    return config;
  }

  /** The host's alarm: deletes a removed runtime whose window has closed (an early alarm is set
   * again for the right time). */
  async alarm() {
    const config = this.kv.get<RuntimeConfig>("config");
    if (!config?.removed) return;
    const due = Date.parse(config.removed.purgeAt);
    if (Date.now() < due) return void this.#alarms?.set(due);
    const instances = new Set(this.kv.get<string[]>("instances") ?? []);
    for (const id of instances)
      await this.#env.FRAGMENT.getByName(`${config.id}/${id}`).call("purge", []);
    for (const who of [config.owner, ...Object.keys(config.access ?? {})])
      await this.#index(who, false);
    await this.#takeAddress(false);
    // its archives in the store are no longer used by it (statewalker-root#980)
    await this.#releaseAll(config.owner, [
      ...Object.entries(config.resolved ?? {}).flatMap(([f, r]) => archivesOf(f, r)),
      ...(this.kv.get<PendingChange>("pending")?.revert ?? []),
      ...(this.kv.get<UsedArchive[]>("leaving") ?? []),
    ]);
    await this.#env.ADDRESSES?.getByName(ADDRESSES_OBJECT).call("leave", [config.id]);
    await this.#host().call("hostForgetApplication", [config.id]);
    dropTables(this.#storage);
    clearTimeout(this.#reporting);
    this.#reporting = this.#room = undefined;
    this.kv = sqlKv(this.#storage.sql);
    // a runtime made anew here records its instances again
    for (const id of Object.keys(this.links)) delete this.links[id];
    this.#jobIndex = undefined;
    this.#deactivate(this.#active);
    this.#active = undefined;
    this.#hub = undefined;
    this.#hubObject = undefined;
    this.#mounts = undefined;
    this.#secrets.clear();
  }

  // ---- export and import ------------------------------------------------------------------

  /** The runtime as a document others can import: no owner, members, revocations or secret
   * values. With `data`, each fragment instance's `export` too. */
  async exportRuntime(options: { data?: boolean } = {}): Promise<RuntimeExport> {
    const config = this.config;
    const workspace: Record<string, unknown> = {};
    const mount: Record<string, Record<string, unknown>> = {};
    for (const [k, v] of this.kv.list("settings/workspace/")) {
      const key = k.slice("settings/workspace/".length);
      if (!key.slice(key.indexOf("/") + 1).startsWith(OF_MEMBERS)) workspace[key] = v;
    }
    for (const [k, v] of this.kv.list("settings/mount/")) {
      const rest = k.slice("settings/mount/".length);
      const slash = rest.indexOf("/");
      const name = rest.slice(0, slash);
      mount[name] = { ...mount[name], [rest.slice(slash + 1)]: v };
    }
    const doc: RuntimeExport = {
      formatVersion: FORMAT_VERSION,
      application: config.application,
      overlay: config.overlay,
      // (one that shows other folders is of this runtime, for a time)
      mounts: config.mounts.filter((m) => typeof m === "string" || !m.shows),
      projects: config.projects ?? [],
      settings: { workspace, mount },
    };
    if (options.data) {
      doc.data = {};
      for (const id of this.#withServer(config, "export")) {
        const link = this.#link(config.id, id);
        doc.data[id] = await link("export", [{ mounts: config.mounts }]);
        // each keyed instance's under "<fragment id>:<key>", after its main one's
        const keys = (await this.#env.FRAGMENT.getByName(instanceName(config.id, id)).call(
          "instanceKeys",
          [],
        )) as string[];
        for (const key of keys)
          doc.data[`${id}:${key}`] = await link(
            "export",
            [{ mounts: config.mounts }],
            undefined,
            key,
          );
      }
    }
    assertDocumentHasNoSecrets(doc);
    return doc;
  }

  /** Creates this runtime, `id`, from an export: its document, then its instances' data. */
  async importRuntime({ id, owner, bundle }: { id: string; owner: string; bundle: RuntimeExport }) {
    if (this.kv.get("config")) throw new Error(`App runtime ${id} exists`);
    const doc = migrate(bundle, "Import");
    assertDocumentHasNoSecrets(doc);
    const config: RuntimeConfig = {
      formatVersion: FORMAT_VERSION,
      id,
      owner,
      application: doc.application,
      overlay: { add: [...doc.overlay.add], exclude: [...doc.overlay.exclude] },
      mounts: doc.mounts,
      projects: doc.projects ?? [],
      // an export names no archives: another host's store may not have them
    };
    this.#commit(config);
    for (const [key, value] of Object.entries(doc.settings?.workspace ?? {}))
      this.kv.put(`settings/workspace/${key}`, value);
    // format 1 named a mount's settings `project`: removed after the next release
    for (const [name, values] of Object.entries(doc.settings?.mount ?? doc.settings?.project ?? {}))
      for (const [key, value] of Object.entries(values))
        this.kv.put(`settings/mount/${name}/${key}`, value);
    const fragments = new Set(this.#withServer(config, "import"));
    // the main instances' data first, then the keyed ones' ("<fragment id>:<key>")
    const entries = Object.entries(doc.data ?? {});
    for (const keyed of [false, true])
      for (const [name, data] of entries) {
        const colon = name.indexOf(":");
        if (colon >= 0 !== keyed) continue;
        const fragmentId = keyed ? name.slice(0, colon) : name;
        if (!fragments.has(fragmentId)) continue;
        await this.#link(id, fragmentId)(
          "import",
          [data, { mounts: config.mounts }],
          undefined,
          keyed ? name.slice(colon + 1) : undefined,
        );
      }
    await this.#index(owner, true);
    await this.#takeAddress(true);
    this.kv.put("indexed", true);
    await this.register();
    // so that it is held to the room its owner has from the start
    if (this.#env.AUTH_OPEN === "1") await this.reportUse();
    return config;
  }

  // ---- moving between hosts (parts.ts; statewalker/statewalker-root#1221) --------------------

  /** What this app runtime is made of: every object and Workflow instance that holds a part of it,
   * the versions it runs and the storages it uses. */
  async parts(): Promise<RuntimeParts> {
    await this.#ready();
    const config = this.config;
    const { id } = config;
    const objects: RuntimeParts["objects"] = [{ kind: "runtime", name: id }];
    const workflows: RuntimeParts["workflows"] = [];
    const unlisted: RuntimeParts["unlisted"] = [];
    let bytes = databaseSize(this.#storage);
    const partsOf = async (fragment: string, key?: string): Promise<InstanceParts> => {
      objects.push({ kind: "fragment", name: instanceName(id, fragment, key) });
      const instance = this.#env.FRAGMENT.getByName(instanceName(id, fragment, key));
      const parts = await instance.call("instanceParts", []);
      bytes += parts.bytes;
      return parts;
    };
    for (const fragment of [...(this.kv.get<string[]>("instances") ?? [])].sort()) {
      const main = await partsOf(fragment);
      for (const key of main.keys) await partsOf(fragment, key);
      for (const w of main.workflows)
        workflows.push(
          w.loaded
            ? {
                workflow: LOADED_WORKFLOW,
                instance: `${await loadedWorkflowScopeOf(id, fragment, w.workflow)}${w.id}`,
              }
            : {
                workflow: workflowNameOf(fragment, w.workflow),
                instance: `${await workflowScopeOf(id)}${w.id}`,
              },
        );
      const own = this.#catalog.fragments.get(fragment)?.bindings?.objects ?? [];
      if (own.length) unlisted.push({ fragment, objects: own.map((o) => o.name) });
    }
    const storages = (mounts: readonly (string | MountDeclaration)[], profile: boolean) =>
      mounts.flatMap((m) =>
        typeof m === "object" && m.shows
          ? []
          : [
              {
                name: nameOf(m),
                backend: String(
                  ((typeof m === "object" ? m.files : undefined) as FilesSpec | undefined)
                    ?.backend ?? "sqlite",
                ),
                ...(profile ? { profile: true as const } : {}),
              },
            ],
      );
    return {
      id,
      owner: config.owner,
      application: config.application,
      fragments: this.fragmentIds(config).map((f) => {
        const archived = config.resolved?.[f];
        const version = archived?.version ?? this.#catalog.fragments.get(f)?.version;
        return {
          id: f,
          ...(version !== undefined ? { version } : {}),
          ...(archived ? { archive: archived.archive } : {}),
        };
      }),
      storages: [...storages(config.mounts, false), ...storages(this.#userMounts(config), true)],
      objects,
      workflows,
      unlisted,
      bytes,
    };
  }

  /** An open host makes a visitor of a key that comes by itself, and visitors own nothing of others
   * (`share`): in an application that came here, its owners whose key has no name yet edit it, and
   * those whom no keeper trusts. */
  async #strangersEdit() {
    const { config } = this;
    if (this.#env.AUTH_OPEN !== "1" || !config.access) return;
    const access = { ...config.access };
    for (const [who, level] of Object.entries(access))
      if (level === "admin") {
        const named =
          !who.startsWith(KEY_PREFIX) ||
          (await this.#env.PROFILE.getByName(who).call("isNamed", []));
        if (!named || !(await this.#trusts(who))) access[who] = "write";
      }
    this.kv.put("config", { ...this.config, access });
  }

  /** This runtime came here from another host (moving.ts): it joins this host's lists, and its
   * archives are in use here. Repeated, it does the same again. Answers its owner. */
  async arrived(): Promise<string> {
    // what it says of its own size is another host's word, or anybody's
    const sizes = this.kv.list(SIZES).map(([k]) => k);
    for (const flag of ["indexed", "addressed", ROOM, ...sizes]) this.kv.delete(flag);
    // nothing is known to limit it here: what was full there isn't, until this host says so
    this.#room = { left: null, at: Date.now() };
    this.#meter.hold(this.#room, () => databaseSize(this.#storage));
    this.#indexChecked = false;
    await this.#strangersEdit();
    await this.#backfillIndex();
    const { id, owner, resolved = {} } = this.config;
    await this.#env.PROFILE.getByName(owner).call("returnRuntime", [id]);
    await this.register();
    for (const [fragment, r] of Object.entries(resolved))
      for (const { archive } of archivesOf(fragment, r))
        await this.#store()
          ?.call("use", [owner, id, fragment, archive])
          .catch(() => {}); // an earlier version, which only a downgrade needs
    await this.reportUse().catch((e) => console.warn("The host was not told what was used", e));
    return owner;
  }

  /** Who asks for a step of the move of runtime `name` of `owner`, by their token (moving.ts): an
   * owner of its address, never an agent. Asked of `arrivalsOf` the address, as the application may
   * be closed or not here; `revoked`: what it had revoked. */
  async mover(
    token: string,
    name: string,
    owner: string,
    revoked: string[] = [],
  ): Promise<{ user: string } | { status: number; error: string }> {
    try {
      if (
        revoked.length &&
        verifyToken(token, this.#env.AUTH_PUBLIC_KEY).isRevoked(new Set(revoked))
      )
        throw new AuthError(401, "The token was revoked");
      const { user } = this.#mover(token, name, "move", owner);
      return { user };
    } catch (e) {
      if (e instanceof AuthError) return { status: e.status, error: e.message };
      throw e;
    }
  }

  /** The ids of the tokens revoked here. */
  revocations(): string[] {
    return this.kv.get<RuntimeConfig>("config")?.revoked ?? [];
  }

  /** Whether this host can take the app runtime that `parts` describes, or every reason why not.
   * Asked of `arrivalsOf` its address, of a person `entry` let bring it. */
  async canTake(parts: RuntimeParts): Promise<TakeAnswer> {
    const profile = this.#env.PROFILE.getByName(parts.owner);
    const under = parts.id.split("/")[0] ?? "";
    const [runtimes, addresses, mounts] = await Promise.all([
      profile.call("runtimes", []),
      this.#env.PROFILE.getByName(under).call("addresses", []),
      profile.call("getSetting", [USER_MOUNTS]),
    ]);
    const store = this.#store();
    const archives = new Set<string>();
    for (const { id, archive } of parts.fragments)
      if (archive && (await store?.call("get", [parts.owner, id, archive, []])))
        archives.add(`${id}@${archive}`);
    const reasons = reasonsNot(parts, {
      runtimes: [...runtimes, ...addresses],
      mounts: new Set(((mounts ?? []) as MountDeclaration[]).map((m) => m.name)),
      archives,
      catalog: this.#catalog,
      backends: new Set(filesBackends()),
      room: await hostRoom(),
    });
    const open = this.#env.AUTH_OPEN === "1";
    const { applications: most } = await this.#host().call("hostLimits", [parts.owner, open]);
    if (most !== undefined && !(await profile.call("mayHave", [parts.id, most])))
      reasons.push({ kind: "permission", message: tooMany(most) });
    const left = await this.#host().call("hostRoom", [parts.owner, open]);
    const limited = left !== undefined && left !== null;
    if (limited && parts.bytes > left) reasons.push({ kind: "room", message: FULL });
    return { ok: !reasons.length, reasons, ...(limited ? { left } : {}) };
  }

  /** The app runtime `id` of `owner` comes here (moving.ts): it counts among those they may have from
   * now on, whether its move ends or not. False when it is one too many. Asked of `arrivalsOf` it. */
  async expects(id: string, owner: string): Promise<boolean> {
    const open = this.#env.AUTH_OPEN === "1";
    const { applications: most } = await this.#host().call("hostLimits", [owner, open]);
    return this.#env.PROFILE.getByName(owner).call("expectRuntime", [id, most]);
  }

  /** The runtime's fragments whose instance answers `method`. */
  #withServer(config: RuntimeConfig, method: string): string[] {
    return this.fragmentIds(config).filter(
      (id) => typeof this.#catalog.fragments.get(id)?.server?.[method] === "function",
    );
  }

  /** A write of the owner's profile (a user mount, a setting, the vault): only under the
   * owner's own token, `caller` (#185, #187). Throws a 401 or 403. */
  #profileWrite(caller: string | undefined) {
    authorizeProfileWrite(caller, this.#env.AUTH_PUBLIC_KEY, this.config.owner, {
      revoked: this.config.revoked,
      runtime: this.config.id,
    });
  }

  /** While path rules exist, only an owner changes the mounts: another mount of the same storage,
   * or a project moved to another mount point, would show protected data at URIs no rule names.
   * Without a caller (the runtime's own work), allowed; so is a mount that shows other folders,
   * whose access follows theirs. */
  #mountChange(caller: string | undefined, mount?: string | MountDeclaration) {
    if (!caller || !this.#rules().length) return;
    if (typeof mount === "object" && mount.shows) return;
    const { user, level } = this.#callerSubject(caller);
    if (level !== "admin")
      throw new AuthError(403, `Only an owner changes the mounts of ${this.config.id}`, user);
  }

  /** A folder of the host's machine is mounted by a keeper of the host, in their own runtime: it
   * may hold the host's own files and its key. */
  async #placed(caller: string | undefined, files: unknown) {
    if (!caller || !isOfHost((files as FilesSpec | undefined)?.backend)) return;
    const { user } = this.#callerSubject(caller);
    if (!(await this.#trusts(user, true)) || !(await this.#trusts(this.config.owner, true)))
      throw new AuthError(403, KEEPERS_ONLY, user);
  }

  async addMount(declaration: string | MountDeclaration, caller?: string) {
    await this.#ready();
    this.#mountChange(caller, declaration);
    const ofUser = isUserMount(declaration);
    if (caller && typeof declaration === "object" && declaration.ofRuntime)
      throw new AuthError(403, "Only the runtime itself mounts what its fragments keep");
    if (typeof declaration === "object") await this.#placed(caller, declaration.files);
    const name = nameOf(declaration);
    if (ofUser) {
      this.#profileWrite(caller);
      // another of the owner's runtimes may have one of this name, which this one may not show
      await this.#writeMount(name, declaration);
    } else {
      const config = this.config;
      if (!config.mounts.some((p) => nameOf(p) === name)) {
        config.mounts.push(declaration);
        this.kv.put("config", config);
      }
    }
    this.#ws.addMount(declaration);
    if (ofUser) await this.#refreshMounts();
    return this.#allMounts();
  }

  async updateMount(name: string, patch: MountPatch, caller?: string) {
    await this.#ready();
    this.#mountChange(caller);
    await this.#placed(caller, patch.files);
    const mine = this.#userMounts().some((m) => m.name === name);
    // a mount declared here may be on an outside storage too: its new place is the owner's word
    const outside = isUserMount(this.#ws.mount(name).options);
    if (mine || (outside && patch.files)) this.#profileWrite(caller);
    const { ofRuntime } = this.#ws.mount(name).options;
    if (patch.files && isUserMount({ name, ofRuntime, files: patch.files }) !== outside)
      throw new Error(
        `The files of "${name}" stay ${outside ? "outside" : "in"} this runtime: mount it anew`,
      );
    const was = this.#ws.mounts().find((p) => p.name === name);
    const before = was?.root;
    const place = patch.mountPoint === undefined ? was?.mountPoint : mountPointOf(patch.mountPoint);
    const taken = this.#ws.mounts().some((p) => p.name !== name && p.mountPoint === place);
    // (one refused below, its place another's, changes nothing)
    if (!taken && (place !== was?.mountPoint || patch.files)) this.#dropShown(name);
    const project = this.#ws.updateMount(name, patch);
    // the runtime's rules name URIs, and the projects declared on it are folders: both follow it
    // to its new mount point; not those of a mount nested under it (the longest mount point holds
    // a path, as `Workspace.mounted` resolves it, #351)
    const after = project.root;
    if (before && before !== after) {
      const config = this.config;
      const nested = this.#ws
        .mounts()
        .filter((m) => m.name !== name && m.root.startsWith(`${before}/`))
        .map((m) => m.root);
      const moved = (path: string) =>
        (path === before || path.startsWith(`${before}/`)) &&
        !nested.some((root) => path === root || path.startsWith(`${root}/`))
          ? `${after}${path.slice(before.length)}`
          : path;
      if (config.rules?.length) {
        config.rules = config.rules.map((r) => {
          const path = resourceOf(r.path);
          return moved(path) !== path ? { ...r, path: uriPath(moved(path)) } : r;
        });
        this.kv.put("config", config);
      }
      if (config.projects?.some((p) => moved(p.path) !== p.path)) {
        config.projects = config.projects.map((p) => ({ ...p, path: moved(p.path) }));
        this.kv.put("config", config);
      }
    }
    if (mine) {
      await this.#writeMount(name, patch);
    } else {
      const config = this.config;
      config.mounts = config.mounts.map((p) => (nameOf(p) === name ? project.options : p));
      this.kv.put("config", config);
    }
    // after both writes: a user's mount's own declarations are read from its new options
    this.#ws.setDeclaredProjects(this.#declared());
    if (mine) await this.#refreshMounts();
    return this.#allMounts();
  }

  async removeMount(name: string, caller?: string) {
    await this.#ready();
    this.#mountChange(caller, this.#ws.mounts().find((m) => m.name === name)?.options);
    const mine = this.#userMounts().some((m) => m.name === name);
    if (mine) {
      this.#profileWrite(caller);
      await this.#writeMount(name, null);
    } else {
      const config = this.config;
      config.mounts = config.mounts.filter((p) => nameOf(p) !== name);
      this.kv.put("config", config);
    }
    this.#dropShown(name); // once it is sure to leave
    this.#ws.removeMount(name);
    if (mine) await this.#refreshMounts();
    return this.#allMounts();
  }

  // ---- the entry points: a token, the authorizer, an audit line ---------------------------

  /** Decides one request of `token` on this runtime (`name`: the runtime the edge routed to);
   * writes its audit line. Returns the user, or throws an AuthError. */
  #authorize(
    token: string,
    name: string,
    operation: string,
    needs: Level,
    extra: { owner?: string; command?: Facts["command"]; resource?: string; peer?: string } = {},
  ): { user: string; teams: string[]; agent?: string } {
    const config = this.kv.get<RuntimeConfig>("config");
    const line = {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      runtime: name,
      operation,
      ...(extra.command ? { command: extra.command.id } : {}),
      ...(extra.resource ? { resource: extra.resource } : {}),
      ...(extra.peer ? { peer: extra.peer } : {}),
    };
    try {
      // what is kept here is of the application at this address, or nobody reaches it
      if (config && config.id !== name) throw new AuthError(403, `${name} is not kept here`);
      const who = authorized(token, this.#env.AUTH_PUBLIC_KEY, {
        runtime: name,
        owner: extra.owner ?? config?.owner ?? "",
        operation,
        needs,
        command: extra.command,
        resource: extra.resource,
        rights: config?.access ?? {},
        peer: extra.peer,
        revoked: config?.revoked,
      });
      this.#log({ ...line, user: who.user, decision: "allow" });
      this.#sawTeams(who.user, who.teams);
      return who;
    } catch (e) {
      const user = (e as AuthError).user;
      this.#log({
        ...line,
        ...(user ? { user } : {}),
        decision: "deny",
        reason: (e as Error).message,
      });
      // a token that holds but is refused (a 403: not a member, or no longer through a team) is
      // still the user's latest: its teams are what the runtime knows of them now, so a job of
      // theirs that runs later counts no team they left (statewalker/statewalker-root#880)
      if (e instanceof AuthError && e.status === 403 && user)
        try {
          const verified = verifyToken(token, this.#env.AUTH_PUBLIC_KEY);
          if (verified.user === user) this.#sawTeams(user, verified.teams);
        } catch {
          // not verified: nothing learned
        }
      throw e;
    }
  }

  #log(line: AuditLine) {
    this.#audit.push(line);
    if (this.#audit.length > 500) this.#audit.shift();
  }

  /** Who brings a runtime owned by `owner` to the address `name`; throws a 401 or 403. */
  #newcomer(token: string, name: string, method: string, owner: string, peer?: string) {
    const who = this.#authorize(token, name, method, "admin", { owner, peer });
    // an address starts with its owner's name: nobody takes one under somebody else's
    const [under = ""] = name.split("/");
    if (under !== who.user && !who.teams.includes(under))
      throw new AuthError(403, `${who.user} may not ${method} ${name}`, who.user);
    return who;
  }

  /** Whether the host trusts `name` with code of their own, or with the `folders` of its machine
   * (people.ts). Where anybody signs in as anybody (`AUTH_DEV`), nobody is a keeper, and the
   * folders are everybody's. A yes is kept for a minute: every call of a fragment that loads code
   * asks. */
  async #trusts(name: string, folders = false): Promise<boolean> {
    if (folders && this.#env.AUTH_DEV === "1") return true;
    const key = folders ? `${name}:folders` : name;
    if ((this.#trusted.get(key) ?? 0) > Date.now()) return true;
    if (!(await this.#env.PROFILE.getByName(PEOPLE).call("hostTrusts", [name, folders])))
      return false;
    if (this.#trusted.size > 200) this.#trusted.clear();
    this.#trusted.set(key, Date.now() + 60_000);
    return true;
  }
  #trusted = new Map<string, number>();

  /** Whether code of this runtime's people runs on the host for `principal`, or for the runtime's
   * own work: its owner is trusted, and so is who asks. With `folders`, whether it opens folders
   * of the host's machine: its owner, whose profile holds such mounts, is a keeper. Those who are
   * not had some from before, which no longer open. */
  async trusts(principal?: string, folders = false): Promise<boolean> {
    return (
      (await this.#trusts(this.config.owner, folders)) &&
      (principal === undefined || (await this.#trusts(principal)))
    );
  }

  /** What `principal`, or the runtime's owner for its own work, is to the host (core.sdk `Standing`).
   * Where nobody keeps the host, as in a browser tab, the owner does. As a keeper only in an
   * application that a keeper owns: whoever owns one chooses what runs in it for everybody. */
  async standing(principal: string = this.config.owner): Promise<Standing> {
    const { owner } = this.config;
    if ((await this.#trusts(owner, true)) && (await this.#trusts(principal, true))) return "keeper";
    if (!(await this.trusts(principal))) return "visitor";
    const kept = () => this.#env.PROFILE.getByName(PEOPLE).call("hostIsKept", []);
    return principal === owner && !(await kept()) ? "keeper" : "person";
  }

  /** Whether `user` may make the runtime `name`: a visitor only one that is theirs by its name, and
   * nobody more than the host lets them have. */
  async #mayMake(user: string, owner: string, name: string) {
    if (!(await this.#trusts(user)) && (owner !== user || !name.startsWith(`${user}/`)))
      throw new AuthError(403, `${user} may not create ${name}`, user);
    const open = this.#env.AUTH_OPEN === "1";
    const { applications: most } = await this.#host().call("hostLimits", [owner, open]);
    if (most === undefined) return;
    if (!(await this.#env.PROFILE.getByName(owner).call("reserveRuntime", [name, most])))
      throw new AuthError(403, tooMany(most), user);
  }

  /** The same, of one who moves an application: an agent administers none. */
  #mover(token: string, name: string, method: string, owner: string, peer?: string) {
    const who = this.#newcomer(token, name, method, owner, peer);
    if (who.agent !== undefined)
      throw new AuthError(403, `An agent may not ${method} on ${name}`, who.user);
    return who;
  }

  /** The public API's one entry (./edge): authorizes `method` for the token's user,
   * then runs it. A refusal is a reply, not an error: it keeps its status over RPC. */
  async entry(
    token: string,
    name: string,
    asked: string,
    given: unknown[],
    peer?: string,
  ): Promise<EntryReply> {
    let method = asked;
    let args = given;
    let who: { user: string; teams: string[]; agent?: string } | undefined;
    try {
      // a peer reaches only a runtime that admits it; any other is not there for it
      if (peer && !(await this.#admits(peer))) return notFound(name);
      const removed = this.kv.get<RuntimeConfig>("config")?.removed;
      if (method === "canTake") {
        const parts = checkedParts(args[0]);
        if (!parts) throw new BadRequest("canTake: needs what `parts` answered on the other host");
        if (parts.id !== name) throw new BadRequest(`canTake: the id is "${name}"`);
        try {
          who = this.#mover(token, name, method, parts.owner, peer);
          const lent = () => this.#env.PROFILE.getByName(parts.owner).call("isLent", [name]);
          if (!takesFrom(this.#env.AUTH_ARRIVALS, who.user) && !(await lent()))
            throw new AuthError(403, "This host takes no applications from you", who.user);
        } catch (e) {
          // a person who may not bring it is told so as any other reason; no valid token is a 401
          if (!(e instanceof AuthError) || e.status !== 403) throw e;
          const reason = { kind: "permission" as const, message: e.message };
          return { value: { ok: false, reasons: [reason] } satisfies TakeAnswer };
        }
      } else if (method === "create" || method === "importRuntime") {
        const options = args[0] as CreateOptions;
        if (options?.id !== name) throw new Error(`${method}: the id is "${name}"`);
        who = this.#newcomer(token, name, method, options.owner, peer);
        if (!this.kv.get("config")) await this.#mayMake(who.user, options.owner, name);
      } else if (removed && method !== "restoreRuntime" && method !== "removeRuntime") {
        return notFound(name);
      } else if (method === "forward") {
        // a request to a fragment's server half: the runtime has the fragment, and it a fetch
        const [fragmentId, request] = args as [string, { method?: string }];
        if (!this.#fetches(String(fragmentId)))
          return { status: 404, error: `No server half "${String(fragmentId)}" to fetch` };
        const reads = request?.method === "GET" || request?.method === "HEAD";
        who = this.#authorize(token, name, "fetch", reads ? "read" : "write", { peer });
      } else if (RUNS.has(method) || method === "httpRoute") {
        // a declared route is its command, its arguments the route's parameters over the rest
        if (method === "httpRoute") {
          const [fragment, verb, path, given] = args as [string, string, string, object?];
          const found = this.#route(String(fragment), String(verb), String(path));
          if (!found) return { status: 404, error: `No route ${verb} ${fragment}/${path}` };
          method = "httpCommand";
          args = [found.command.id, { ...given, ...found.params }];
        }
        // the command that `run_command` names is called as its own tool: what it may do, and what its
        // person is asked, is that command's
        if (method === "tool" && args[0] === RUN_TOOL) {
          const { command: id, args: given = {} } = (args[1] ?? {}) as Record<string, unknown>;
          if (typeof id !== "string" || typeof given !== "object" || !given || Array.isArray(given))
            return {
              status: 400,
              error: `${RUN_TOOL} takes { command: "<its id>", args: { … } }`,
            };
          const name = toolName(id);
          if (!this.#tool(name)) {
            const message = `No command "${id}": use the id of one you were given`;
            return { status: 404, error: message, failure: { code: "not-found", message } };
          }
          args = [name, given, ...args.slice(2)];
        }
        const command =
          method === "tool"
            ? this.#tool(String(args[0]))
            : method === "httpCommand"
              ? this.#httpCommand(String(args[0]))
              : this.kv.get("config")
                ? this.#ws.registry.command(String(args[0]))
                : undefined;
        if (method === "tool" && !command)
          return { status: 404, error: `Unknown tool "${String(args[0])}"` };
        if (method === "httpCommand" && !command)
          return { status: 404, error: `No command "${String(args[0])}" over HTTP` };
        const id = command?.id ?? String(args[0]);
        who = this.#authorize(token, name, "run", command?.access ?? "write", {
          command: { id, access: command?.access ?? "write", expose: command?.expose ?? [] },
          peer,
        });
        if (peer) {
          if (this.#peerOf.size > 200) this.#peerOf.clear();
          this.#peerOf.set(token, peer);
        }
      } else {
        const needs = NEEDS[method];
        if (!needs) throw new Error(`No method "${method}" on a runtime's API`);
        const resource = method.endsWith("Content") ? String(args[0]) : undefined;
        who = this.#authorize(token, name, OPERATION[method] ?? method, needs, { resource, peer });
        // an owner: the owning user, or a member of the owning team
        const owner = this.config.owner;
        if (OWNER_ONLY.has(method) && who.user !== owner && !who.teams.includes(owner))
          return removed
            ? notFound(name)
            : { status: 403, error: `Only the owner of ${name} may ${method}` };
        // an agent never administers: it would widen its own access (path rules, sharing,
        // consent, fragments; statewalker/statewalker-root#858)
        if (who.agent !== undefined && needs === "admin")
          return { status: 403, error: `An agent may not ${method} on ${name}` };
      }
      // the caller's path rules: a hidden URI named in the call is missing; a read-only one is
      // not written through the content route
      const access = DATA.has(method) && this.kv.get("config") ? this.#accessFor(who) : undefined;
      if (access) {
        const named = RUNS.has(method) ? args[1] : args[0];
        const need = method === "writeContent" ? "write" : "read";
        for (const uri of urisIn(named)) this.#check(access, uri, need, who.user);
      }
      if (method === "writeContent") this.#writes(String(args[0]), who);
      // a forwarded request: the URIs its query names, as a command's arguments (its reply is
      // the server half's bytes, which it filters itself for the envelope's principal)
      if (method === "forward" && this.kv.get("config")) {
        const forwardAccess = this.#accessFor(who);
        const query = (args[1] as { query?: unknown } | undefined)?.query;
        if (forwardAccess)
          for (const uri of urisIn(query)) this.#check(forwardAccess, uri, "read", who.user);
      }
      if (this.kv.get("config")) {
        this.#meter.add({
          requests: 1,
          ...(method === "writeContent" ? { received: weigh(args[1]) } : {}),
        });
        this.#used();
      }
      // the method is one its kind lists (rpc.ts), so it exists
      const fn = (this as unknown as Record<string, (...a: unknown[]) => unknown>)[method] as (
        ...a: unknown[]
      ) => unknown;
      // a command acts for its caller: the token goes with the call, on the server only, to the
      // operations that authorize it themselves (a profile write)
      const callArgs =
        method === "tool"
          ? [args[0], args[1], token, args[2] ?? undefined, args[3]]
          : RUNS.has(method) || method === "forward"
            ? [args[0], args[1], token]
            : method === "openapi"
              ? [name, token, peer]
              : method === "instructions"
                ? [token, args[0]]
                : method === "leaveRuntime"
                  ? [token]
                  : method === "tools"
                    ? [args[0], token]
                    : method === "recordInvite" || method === "cancelInvite"
                      ? [args[0], who.user]
                      : args;
      const value = await fn.apply(this, callArgs);
      if (!access) return { value };
      // the safety net: nothing the caller may not read leaves, whatever a fragment returned
      const out = redact(value, (uri) => access(uri) !== "hidden");
      if (out === undefined && value !== undefined) return { status: 404, error: "Not found" };
      return { value: out };
    } catch (e) {
      // a refusal from inside the call (a protected operation) keeps its status too
      if (e instanceof AuthError) return { status: e.status, error: e.message };
      if (e instanceof BadRequest) return { status: 400, error: e.message };
      // a command's failure (command-checks.ts): its status, its message, and the failure itself
      if (e instanceof CommandFailure) {
        const failure = e.toJSON();
        // the person who ran it is answered what their own list says: no other way carries it
        const own = method === "run" ? await this.#listFailed(e, token) : undefined;
        if (own) failure.message = own.message;
        return { status: failureStatus(e.code), error: failure.message, failure };
      }
      throw e;
    }
  }

  /** A connection's admission: "runtime" (the view hub) needs read, and only reads without
   * write; "events" (an attached client's events) needs read; "storage" (the page's storages and
   * vault) is the owner's. `token` comes back for `serve`, which keeps it on the server for the
   * connection's actions; never send it on. */
  admit(
    token: string,
    name: string,
    kind: ConnectionKind,
  ):
    | { user: string; readOnly: boolean; token: string }
    | { status: 401 | 403 | 404; error: string } {
    try {
      if (this.kv.get<RuntimeConfig>("config")?.removed) return notFound(name);
      const { user, teams } = this.#authorize(
        token,
        name,
        kind === "runtime" ? "view" : kind,
        kind === "storage" ? "admin" : "read",
      );
      const config = this.kv.get<RuntimeConfig>("config");
      const level = config && memberLevel({ user, teams }, config.owner, config.access ?? {});
      return { user, readOnly: level === "read", token };
    } catch (e) {
      if (e instanceof AuthError) return { status: e.status, error: e.message };
      throw e;
    }
  }

  /** The caller's user and level here (`RuntimeApi.principal`). No caller is refused, never
   * taken for the owner (a view action whose connection id holds different tokens is refused
   * before it runs: runtime-views.ts, `callerOf`). */
  principal(caller?: string): Principal {
    const subject = this.#callerSubject(caller);
    const { user, teams, agent } = subject;
    const level = reachOf(subject);
    return { user, teams: [...(teams ?? [])], level, ...(agent !== undefined ? { agent } : {}) };
  }

  /** A member's user and level now, without their call (`RuntimeApi.member`): the teams their
   * latest token here named. A 403 for one who is not a member. */
  member(user: string): Principal {
    const { level, teams } = this.#subject(user, this.#teamsOf(user));
    return { user, teams: [...(teams ?? [])], level };
  }

  /** The teams `user`'s latest token verified here named (`member`), kept with the runtime so
   * they count after it wakes, before the member calls again. */
  #teamsOf(user: string): string[] {
    return this.kv.get<string[]>(`teams/${user}`) ?? [];
  }

  /** Keeps the teams `user`'s latest verified token named (`member`); written only when they
   * change. */
  #sawTeams(user: string, teams: readonly string[]) {
    const known = this.#teamsOf(user);
    if (known.length === teams.length && known.every((t, i) => t === teams[i])) return;
    if (teams.length) this.kv.put(`teams/${user}`, [...teams]);
    else this.kv.delete(`teams/${user}`);
  }

  // ---- identity and access (statewalker/statewalker-root#740) ------------------------------

  /** Every path rule: the runtime's, then each project's, its paths under its root. */
  #rules(config: RuntimeConfig = this.config): PathRule[] {
    const mounts = [...config.mounts, ...this.#userMounts(config)];
    return [
      ...(config.rules ?? []),
      ...mounts.flatMap((p) =>
        typeof p === "string"
          ? []
          : ((p.rules as PathRule[] | undefined) ?? []).map((r) => ({
              ...r,
              path: `resource://${p.mountPoint ?? p.name}/${r.path.replace(/^\/+/, "")}`,
            })),
      ),
    ];
  }

  /** The mounts that show other folders' files (`MountDeclaration.shows`), whose access follows
   * those folders'. */
  #shown(): ShownAt[] {
    return this.config.mounts.flatMap((m) =>
      typeof m !== "string" && m.shows
        ? [{ root: `resource://${m.mountPoint ?? m.name}`, ...m.shows }]
        : [],
    );
  }

  /** Takes away the mounts that show a folder of the mount `name`, which leaves or moves, and those
   * that show one of theirs. */
  #dropShown(name: string) {
    const config = this.config;
    const gone = new Set([name]);
    const isGone = (uri: string) => {
      try {
        return gone.has(this.#ws.resource(uri).mount.name);
      } catch {
        return true; // in no mount any more
      }
    };
    for (let before = 0; before !== gone.size; ) {
      before = gone.size;
      for (const m of config.mounts)
        if (typeof m !== "string" && m.shows?.folders.some(isGone)) gone.add(m.name);
    }
    gone.delete(name);
    if (!gone.size) return;
    config.mounts = config.mounts.filter((m) => !gone.has(nameOf(m)));
    this.kv.put("config", config);
    for (const it of gone) this.#ws.removeMount(it);
  }

  /** The default path rules of this runtime's fragments (`Fragment.rules`,
   * statewalker/statewalker-root#858): under the owner's, only narrowing (./access
   * `pathAccess`). */
  #defaults(config: RuntimeConfig = this.config): PathRule[] {
    return this.fragmentIds(config).flatMap((id) =>
      (this.#catalog.fragments.get(id)?.rules ?? []).map((r) => ({ ...r })),
    );
  }

  /** A member's subject here: their user, teams, level and the agent acting for them, if any; a
   * 403 for anyone else. */
  #subject(user: string, teams: readonly string[], config = this.config, agent?: string): Subject {
    const level = memberLevel({ user, teams }, config.owner, config.access ?? {});
    if (!level) throw new AuthError(403, `${user} is not a member of ${config.id}`, user);
    return { user, teams: [...teams], level, ...(agent !== undefined ? { agent } : {}) };
  }

  /** The subject's path rules, compiled once; undefined while no rule (the owner's or a
   * fragment's default) exists anywhere here, and no files hold the agent. */
  #accessOf(
    subject: Subject,
    defaults: PathRule[] = this.#defaults(),
  ): ((uri: string) => ResourceAccess) | undefined {
    // a rule kept for a key the subject's name had before a recovery names them by that name again:
    // `pathAccess` then only narrows with it, so what it hides stays hidden from them
    const { people = {} } = this.config;
    const rules = this.#rules().map((r) =>
      r.user !== undefined &&
      Object.hasOwn(people, r.user) &&
      people[r.user] === subject.user &&
      !subject.teams?.includes(r.user)
        ? { ...r, user: subject.user }
        : r,
    );
    const shown = this.#shown();
    const held = subject.agent !== undefined && agentOf(subject.agent).within.length > 0;
    if (!rules.length && !defaults.length && !shown.length && !held) return undefined;
    const key = JSON.stringify([rules, defaults, subject, shown]);
    let compiled = this.#compiled.get(key);
    if (!compiled) {
      if (this.#compiled.size > 200) this.#compiled.clear();
      compiled = pathAccess(rules, subject, defaults);
      if (shown.length) compiled = shownAccess(compiled, shown);
      this.#compiled.set(key, compiled);
    }
    return compiled;
  }

  /** What an authorized caller may do where: undefined while no rule exists anywhere here. */
  #accessFor(who: { user: string; teams: string[]; agent?: string }) {
    return this.#accessOf(this.#subject(who.user, who.teams, this.config, who.agent));
  }

  /** A caller's token as a member's subject: a 401 if it does not hold (or was revoked), a 403 for
   * a non-member. A token holds for a minute without being verified again. */
  #callerSubject(caller: string | undefined): Subject {
    if (!caller) throw new AuthError(401, "No caller");
    const config = this.config;
    // a job's runtime step acting for its starter (`jobStep`): a member as the runtime knows them
    // now, refused (403) once they are not
    const step = this.#stepCallers.get(caller);
    if (step) return this.#subject(step.user, this.#teamsOf(step.user), config, step.agent);
    let known = this.#verified.get(caller);
    if (!known || known.until < Date.now()) {
      const verified = verifyToken(caller, this.#env.AUTH_PUBLIC_KEY);
      const { user, teams, agent } = verified;
      if (config.revoked?.length && verified.isRevoked(new Set(config.revoked)))
        throw new AuthError(401, "The token was revoked");
      if (this.#verified.size > 200) this.#verified.clear();
      known = {
        user,
        teams,
        ...(agent !== undefined ? { agent } : {}),
        until: Date.now() + 60_000,
      };
      this.#verified.set(caller, known);
      this.#sawTeams(user, teams);
    }
    return this.#subject(known.user, known.teams, config, known.agent);
  }

  /** What the caller may do at a URI (their level wherever no rule applies). */
  #callerAccess(caller: string | undefined, defaults = true): (uri: string) => ResourceAccess {
    const subject = this.#callerSubject(caller);
    // an agent held to chosen files is told of nothing else: the defaults hold for it always (not for one
    // that reaches all files but some)
    const all =
      defaults || agentOf(subject.agent ?? "").within.some((files) => !files.includes("**"));
    return this.#accessOf(subject, all ? undefined : []) ?? this.#levelOnly(subject);
  }

  /** With no rules, a subject's level everywhere: one function per subject, so what callers cache
   * by it (system.files' guarded storages, its natures) is kept across calls. */
  #levelOnly(subject: Subject): (uri: string) => ResourceAccess {
    const key = JSON.stringify(["level", subject]);
    let compiled = this.#compiled.get(key);
    if (!compiled) {
      if (this.#compiled.size > 200) this.#compiled.clear();
      compiled = () => reachOf(subject);
      this.#compiled.set(key, compiled);
    }
    return compiled;
  }

  /** Throws unless `access` allows `need` at `uri`: hidden is a 404 (as missing), read-only a 403
   * for a write. */
  #check(
    access: (uri: string) => ResourceAccess,
    uri: string,
    need: "read" | "write",
    user?: string,
  ) {
    const at = access(uri);
    if (at === "hidden") throw new AuthError(404, `No ${uri}`, user);
    if (need === "write" && at === "read")
      throw new AuthError(403, `${user ?? "The caller"} may not write ${uri}`, user);
  }

  /** Notes who writes `uri` now; notes of writes that came to nothing are let go. */
  #writes(uri: string, { user, agent }: Writer) {
    const now = Date.now();
    if (this.#writing.size >= MAX_WRITING)
      for (const [other, { at }] of this.#writing)
        if (now - at >= WRITING_MS) this.#writing.delete(other);
    this.#writing.set(uri, { user, ...(agent !== undefined ? { agent } : {}), at: now });
  }

  /** An instance's batched `access/check` (`ServerContext.access`): what the envelope's principal
   * may do at each URI. Without a principal (the runtime's own work), everything. */
  accessCheck(envelope: Envelope, uris: string[]): Record<string, ResourceAccess> {
    if (!envelope?.principal) return Object.fromEntries(uris.map((u) => [u, "admin"]));
    // a call that names no teams (a job's run: its starter's user and agent only) counts the teams
    // the user's latest token here named, as they stand now
    const subject = this.#subject(
      envelope.principal,
      envelope.teams ?? this.#teamsOf(envelope.principal),
      this.config,
      envelope.agent,
    );
    const access = this.#accessOf(subject);
    return Object.fromEntries(uris.map((u) => [u, access ? access(u) : reachOf(subject)]));
  }

  /** Replaces the runtime's path rules (a project's own are on its declaration). */
  async setRules(rules: PathRule[]) {
    if (!Array.isArray(rules)) throw new Error("setRules: a list of path rules");
    const checked = rules.map((r) => {
      if (typeof r?.path !== "string" || !r.path || !MODES.includes(r.mode))
        throw new Error(`Not a path rule: ${JSON.stringify(r)}`);
      if (r.role !== undefined) levelOf(r.role);
      return {
        path: r.path,
        mode: r.mode,
        ...(r.user !== undefined ? { user: String(r.user) } : {}),
        ...(r.role !== undefined ? { role: r.role } : {}),
        ...(r.agent === true ? { agent: true as const } : {}),
      };
    });
    const people: Record<string, string> = {};
    const clean: PathRule[] = [];
    for (const r of checked) {
      const user = r.user === undefined ? undefined : await this.#principalFor(r.user);
      if (user !== undefined && user !== r.user) people[user] = r.user as string;
      clean.push({ ...r, ...(user !== undefined ? { user } : {}) });
    }
    const config = this.config;
    const before = config.rules ?? [];
    config.rules = clean;
    this.#namePeople(config, people);
    this.kv.put("config", config);
    // only the rules that changed: one kept as it was changes nothing
    const key = (r: PathRule) => JSON.stringify(r);
    const was = new Set(before.map(key));
    const now = new Set(clean.map(key));
    this.#rulesChanged([
      ...before.filter((r) => !now.has(key(r))),
      ...clean.filter((r) => !was.has(key(r))),
    ]);
    return clean;
  }

  /** Path rules that changed name these paths: what was derived from them (a build's output)
   * may now show it to people it is hidden from. They go into the change stream as changed, and
   * so does the root of every project under them, so that whoever derives from them (the build
   * fragment) looks again (#367). */
  #rulesChanged(rules: readonly PathRule[]) {
    const ws = this.#active?.workspace;
    if (!ws) return; // asleep: nothing derives from them until it wakes and builds anew
    const uris = new Set<string>();
    for (const r of rules) {
      // a glob's folder: what comes before its first `*`; its names are as they are
      const base = resourceOf(r.path);
      const at = base.indexOf("*");
      const folder = (at < 0 ? base : base.slice(0, base.lastIndexOf("/", at))).replace(/\/+$/, "");
      // a glob from the mount on (`resource://*/…`) may name any project
      const all = !folder.includes("://") || /^[\w+.-]+:\/\/$/.test(`${folder}/`);
      if (!all) uris.add(uriPath(folder));
      // the projects under it, and the one holding it: a rule on a project's output folder
      // is no change of its sources, which the root reports
      for (const p of ws.projects()) {
        const root = resourceOf(p.root);
        if (all || within(root, folder) || within(folder, root)) uris.add(p.root);
      }
    }
    for (const uri of uris) ws.changed(uri);
  }

  /** The owner's consent to a fragment in this runtime only; Block also removes it if installed
   * (its data is kept). */
  async consent(fragmentId: string, decision: Consent) {
    if (!this.#catalog.fragments.has(fragmentId)) throw new Error(`No fragment "${fragmentId}"`);
    return this.#decide(fragmentId, decision);
  }

  /** `consent`, also for a fragment that this host does not have yet. */
  async #decide(fragmentId: string, decision: Consent) {
    if (!CONSENTS.includes(decision))
      throw new Error(`Not a consent: "${String(decision)}" (allow, ask, block)`);
    const config = this.config;
    config.consent = { ...config.consent, [fragmentId]: decision };
    this.kv.put("config", config);
    if (decision === "block") this.#dropProposal(fragmentId);
    if (decision === "block" && this.fragmentIds(config).includes(fragmentId))
      await this.remove(fragmentId);
    return this.config.consent;
  }

  /** The key of the person who signs in under `name`, as a principal; undefined when nobody does. */
  async #keyOf(name: string): Promise<string | undefined> {
    const key = await this.#env.PROFILE.getByName(name).call("principal", []);
    return (key as string | null | undefined) ?? undefined;
  }

  /** The principal a name stands for in the access list and the path rules: the key of the person
   * who signs in under it, else the name itself (a team, or a user of a host without keys). Where
   * the owner signs in with a key, a name that is neither a person's nor a team's a caller here is
   * in is refused (404): it would give access to nobody, and show as if it did. */
  async #principalFor(name: string): Promise<string> {
    if (name.startsWith(KEY_PREFIX)) return name;
    const key = await this.#keyOf(name);
    if (key) return key;
    const { owner } = this.config;
    const team = () =>
      this.kv.list("teams/").some(([, teams]) => (teams as string[]).includes(name));
    if (name !== owner && !team() && (await this.#keyOf(owner)))
      throw new AuthError(404, `Nobody called "${name}" has joined this host yet`);
    return name;
  }

  /** Keeps the names of the people `config` names by key, with those of `added`. */
  #namePeople(config: RuntimeConfig, added: Record<string, string> = {}) {
    const used = new Set([
      ...Object.keys(config.access ?? {}),
      ...(config.rules ?? []).flatMap((r) => r.user ?? []),
    ]);
    config.people = Object.fromEntries(
      Object.entries({ ...config.people, ...added }).filter(([principal]) => used.has(principal)),
    );
  }

  /** Gives `who` (a person by name or by key, or a team) a role (or a level) on this runtime, or
   * (null) takes it back. The access list keeps a person's key, not their name: whoever takes the
   * name with another key later has no access until it is given again, and then the entry and the
   * path rules of the lost key become the new one's. */
  async share(who: string, role: Role | Level | null) {
    const level = role ? levelOf(role) : undefined;
    // the owner holds the runtime by name: their entry is never a key
    const principal =
      level && who !== this.config.owner ? await this.#principalFor(who) : undefined;
    // a key that has no name here may come by itself later, as a visitor
    if (level === "admin" && who.startsWith(KEY_PREFIX) && !this.config.people?.[who])
      throw new AuthError(403, "An owner is added by the name they have here, not by their key");
    // an owner installs code, opens addresses and moves the application
    if (principal && level === "admin" && !(await this.#trusts(principal)))
      throw new AuthError(403, `${who} can be an editor or a viewer here. ${VISITOR_ROLE}`);
    // taken back by name: also what was given to the person's key itself
    const theirs =
      level || who === this.config.owner || who.startsWith(KEY_PREFIX)
        ? undefined
        : await this.#keyOf(who);
    const config = this.config;
    const { people = {} } = config;
    const access = { ...config.access };
    const named = Object.keys(people).filter((p) => people[p] === who && p !== principal);
    const dropped = [...new Set([who, ...named, ...(theirs ? [theirs] : [])])].filter(
      (p) => p !== principal && Object.hasOwn(access, p),
    );
    for (const p of dropped) delete access[p];
    if (level) access[principal ?? who] = level;
    config.access = access;
    let rulesMoved = false;
    if (principal && principal !== who) {
      const old = new Set([who, ...named]);
      rulesMoved = !!config.rules?.some((r) => r.user !== undefined && old.has(r.user));
      config.rules = config.rules?.map((r) =>
        r.user !== undefined && old.has(r.user) ? { ...r, user: principal } : r,
      );
      this.#namePeople(config, { [principal]: who });
    } else this.#namePeople(config);
    this.kv.put("config", config);
    if (rulesMoved) this.#rulesChanged(config.rules ?? []);
    this.#recheckConnections();
    for (const p of dropped) if (p !== config.owner) await this.#index(p, false);
    // not the owner's: named back by their key, they are a member still
    for (const p of dropped) if (p !== config.owner) this.#viewStates().forget(p);
    if (level && who !== config.owner) await this.#index(principal ?? who, true);
    // a link still waiting would bring back whoever is removed
    if (!level) this.#endInvitesOf(people[who] ?? who);
    await this.register();
    this.#membersChanged();
    return access;
  }

  /** Keeps an invite the edge makes for `by`, an owner here (./edge/sign-in): what it gives and
   * when it ends. The link itself never comes to the runtime, whose code may be anybody's. */
  recordInvite(
    { id, name, level, expires }: Pick<InviteRecord, "id" | "name" | "level" | "expires">,
    by: string,
  ) {
    const now = Date.now();
    const kept = this.kv.list("invite/") as [string, StoredInvite][];
    for (const [k, i] of kept) if (i.expires < now - INVITES_KEPT) this.kv.delete(k);
    if (kept.filter(([, i]) => this.#inviteNow(i).state === "waiting").length >= MAX_WAITING)
      throw new BadRequest(`${MAX_WAITING} invites are waiting already: cancel some first`);
    const events = [{ kind: "created" as const, at: now, by }];
    this.kv.put(`invite/${id}`, { id, name, level: levelOf(level), by, expires, events });
    this.#membersChanged();
  }

  /** An invite as it stands: ended by its last event, by its time, or because who made it may not
   * share this runtime any more. */
  #inviteNow(invite: StoredInvite): InviteRecord {
    const last = invite.events.at(-1);
    if (last && last.kind !== "created") return { ...invite, state: last.kind };
    if (invite.expires <= Date.now())
      return {
        ...invite,
        state: "expired",
        events: [...invite.events, { kind: "expired", at: invite.expires }],
      };
    const { owner, access = {} } = this.config;
    const maker = memberLevel({ user: invite.by, teams: this.#teamsOf(invite.by) }, owner, access);
    return { ...invite, state: maker === "admin" ? "waiting" : "cancelled" };
  }

  /** An invite made here; undefined for one this runtime does not have (it is gone, or removed). */
  inviteOf(id: string): InviteRecord | undefined {
    const config = this.kv.get<RuntimeConfig>("config");
    if (!config || config.removed) return undefined;
    const invite = this.kv.get<StoredInvite>(`invite/${id}`);
    return invite && this.#inviteNow(invite);
  }

  /** The invites made here, the latest first. */
  invites(): InviteRecord[] {
    return this.kv
      .list("invite/")
      .map(([, invite]) => this.#inviteNow(invite as StoredInvite))
      .sort((a, b) => (b.events[0]?.at ?? 0) - (a.events[0]?.at ?? 0));
  }

  /** Its person's answer, as the edge took it: accepted, they get the role it was made for. An
   * invite that has ended stays as it is. */
  async answerInvite(
    id: string,
    answer: "accepted" | "declined",
  ): Promise<InviteState | undefined> {
    const invite = this.inviteOf(id);
    if (invite?.state !== "waiting") return invite?.state;
    if (answer === "accepted") {
      await this.share(invite.name, invite.level);
      // one link, one role: another made for the same person would change it later
      this.#endInvitesOf(invite.name, id);
    }
    return this.#endInvite(id, answer);
  }

  /** Ends the invites that wait for the person `name`, but `kept`. */
  #endInvitesOf(name: string, kept?: string) {
    for (const i of this.invites())
      if (i.name === name && i.id !== kept && i.state === "waiting")
        this.#endInvite(i.id, "cancelled");
  }

  /** Ends an invite nobody answered yet. */
  cancelInvite(id: string, by: string): InviteState | undefined {
    const state = this.inviteOf(String(id))?.state;
    return state === "waiting" ? this.#endInvite(id, "cancelled", by) : state;
  }

  #endInvite(id: string, kind: "accepted" | "declined" | "cancelled", by?: string) {
    const invite = this.kv.get<StoredInvite>(`invite/${id}`) as StoredInvite;
    const event = { kind, at: Date.now(), ...(by ? { by } : {}) };
    this.kv.put(`invite/${id}`, { ...invite, events: [...invite.events, event] });
    this.#membersChanged();
    return kind;
  }

  #membersChanged() {
    for (const listener of [...this.#membersListeners])
      try {
        listener();
      } catch (e) {
        console.error("A listener of the members failed:", e);
      }
  }

  /** The highest `dataVersion` that wrote fragment `id`'s data here. */
  #dataOf(id: string): number {
    return this.kv.get<number>(`dataVersion/${id}`) ?? 1;
  }

  /** The `Fragments` adapter: the fragments read as a member, changed with the owner's own token. */
  #fragmentsApi(): FragmentsApi {
    const member = (caller?: string) => {
      if (caller) this.#callerSubject(caller);
    };
    const owns = (method: string, caller?: string) => {
      if (!caller) throw new AuthError(401, "No caller");
      const { id, owner } = this.config;
      const peer = this.#peerOf.get(caller);
      const who = this.#authorize(caller, id, method, "admin", peer ? { peer } : {});
      if (who.agent !== undefined)
        throw new AuthError(403, `${who.user}'s agent may not ${method} in ${id}`, who.user);
      if (who.user !== owner && !who.teams.includes(owner))
        throw new AuthError(403, `Only the owner of ${id} may ${method}`, who.user);
    };
    const installed = async (
      id: string,
      { version, archive, origin, brought }: Omit<ResolvedFragment, "previous">,
    ): Promise<InstalledArchive> => {
      const stored = (await this.#store()?.call("get", [this.config.owner, id, archive, []])) as
        | StoredArchive
        | undefined;
      const manifest = stored?.manifest.manifest;
      return {
        version,
        archive,
        ...(origin ? { origin } : {}),
        ...(manifest ? { manifest } : {}),
        ...(brought ? { brought } : {}),
      };
    };
    /** Who says in its manifest that it needs what, of those installed: its code need not ask. */
    const needs = async () => {
      const out = new Map<string, string[]>();
      for (const [id, now] of Object.entries(this.config.resolved ?? {}))
        if (this.#includes(this.config, id)) {
          const { manifest } = await installed(id, now);
          out.set(
            id,
            (manifest?.requires ?? []).flatMap((r) => r.fragment ?? []),
          );
        }
      return out;
    };
    const leaving = async (id: string) => {
      const needed = await needs();
      const out = [id];
      for (const gone of out)
        for (const other of needed.get(gone) ?? []) {
          const stays = [...needed].some(([by, its]) => !out.includes(by) && its.includes(other));
          if (this.config.resolved?.[other]?.brought && !stays && !out.includes(other))
            out.push(other);
        }
      return out;
    };
    /** Throws unless the owner's consent to the development builds of a repository covers it. */
    const follows = async (releases: ReleaseToInstall[]) => {
      for (const { archive, origin } of releases) {
        const id = "hash" in archive ? archive.id : archive.manifest.id;
        // what runs, or is about to
        const waits = this.kv.get<PendingChange>("pending")?.config;
        const now = (waits ?? this.config).resolved?.[id];
        const its = now?.origin;
        if (!its?.development || !origin?.development || its.repository !== origin.repository)
          throw new AuthError(401, `Nobody asked for "${id}"`);
        const before = (await installed(id, now as ResolvedFragment)).manifest;
        const had = before?.permissions.enforced;
        if ("hash" in archive || !("permissions" in archive.manifest))
          throw new AuthError(403, `"${id}" does not say what it asks the host for`);
        const more: string[] = archive.manifest.permissions.enforced.bindings.filter(
          (b) => !had?.bindings.includes(b),
        );
        // code of its own in the page acts as whoever opens it
        if (hasClient(archive.manifest) && !hasClient(before)) more.push("views of its own");
        if (more.length)
          throw new AuthError(403, `"${id}" asks the host for more now: ${more.join(", ")}`);
      }
    };
    return {
      platform: PLATFORM_VERSION,
      checkOwner: (o) => owns("change the fragments", o?.caller),
      installs:
        !this.#repository || !this.#env.STORE ? "none" : this.#repository.off ? "off" : "on",
      list: async (o) => {
        member(o?.caller);
        const { resolved = {} } = this.config;
        const present = new Set([...this.fragmentIds(), ...this.sidecarIds()]);
        const out: HostFragment[] = [];
        for (const id of [...this.#catalog.fragments.keys()].sort()) {
          const fragment = this.#catalog.fragments.get(id);
          const { previous, ...now }: Partial<ResolvedFragment> = resolved[id] ?? {};
          const release = now.archive ? await installed(id, now as ResolvedFragment) : undefined;
          const version = release?.version ?? fragment?.version;
          out.push({
            id,
            title: fragment?.title ?? id,
            ...(version ? { version } : {}),
            present: present.has(id),
            ...(release
              ? {
                  installed: {
                    ...release,
                    ...(previous ? { previous: await installed(id, previous) } : {}),
                  },
                }
              : {}),
          });
        }
        return out;
      },
      failed: (o) => {
        member(o?.caller);
        return this.kv.get<string>("failed");
      },
      blocked: (o) => {
        member(o?.caller);
        return Object.entries(this.config.consent ?? {})
          .filter(([, consent]) => consent === "block")
          .map(([id]) => id)
          .sort();
      },
      install: async (releases, { caller } = {}) => {
        if (caller) owns("install", caller);
        else await follows(releases);
        return this.#installReleases(releases, !caller);
      },
      remove: async (id, { caller, deleteData }) => {
        owns("remove", caller);
        const needed = [...(await needs())].flatMap(([other, its]) =>
          other !== id && its.includes(id) ? [other] : [],
        );
        if (needed.length)
          throw new Error(`Fragment "${id}" is required by "${needed.join('", "')}"`);
        const [, ...along] = await leaving(id);
        return this.remove(id, { deleteData: !!deleteData, along });
      },
      leaving: async (id, o) => {
        member(o?.caller);
        return leaving(id);
      },
      block: async (id, blocked, { caller }) => {
        owns("consent", caller);
        await this.#decide(id, blocked ? "block" : "ask");
      },
    };
  }

  /** Stores the archives of `releases` and installs them as one change, or neither (`newer`:
   * `#installLoaded`). */
  async #installReleases(releases: ReleaseToInstall[], newer = false): Promise<string[]> {
    const store = this.#store();
    if (!store || !this.#repository)
      throw new Error("This host runs only the fragments it was built with");
    await this.#loadable();
    const { owner } = this.config;
    const entries: (ArchiveEntry & Pick<ResolvedFragment, "origin" | "data" | "brought">)[] = [];
    const stored: UsedArchive[] = [];
    try {
      for (const { archive, origin, brought } of releases) {
        let at: { id: string; hash: string };
        if ("hash" in archive) at = archive;
        else {
          const id = archive.manifest.id;
          const before = (await store.call("list", [owner, id])) as ArchiveEntry[];
          at = (await store.call("put", [owner, archive])) as ArchiveEntry;
          if (!before.some((b) => b.hash === at.hash))
            stored.push({ id: at.id, archive: at.hash, drop: true });
        }
        const { id, hash } = at;
        const kept = (await store.call("get", [owner, id, hash, []])) as StoredArchive | undefined;
        if (!kept) throw new Error(`No archive ${id}@${hash} in the store`);
        // one just removed is in the code that runs until the next starts
        const left = this.kv.get<UsedArchive[]>("leaving")?.some((l) => l.id === id);
        if (this.#catalog.fragments.has(id) && !this.config.resolved?.[id] && !left)
          throw new Error(`"${id}" is one of the host's own fragments: no release replaces it`);
        const data = kept.manifest.manifest?.dataVersion ?? 1;
        if (data < this.#dataOf(id))
          throw new Error(
            `"${id}" ${kept.manifest.version} cannot read the data that a later version wrote here`,
          );
        entries.push({
          id,
          version: kept.manifest.version,
          hash,
          runtimes: [],
          data,
          ...(origin ? { origin } : {}),
          ...(brought ? { brought } : {}),
        });
      }
      return await this.#installLoaded(entries, newer);
    } catch (e) {
      await this.#releaseAll(owner, stored);
      throw e;
    }
  }

  /** The `Members` adapter: the access list read as a member, changed as `share` is at the entry
   * (an admin's own token, with its audit line). */
  #membersApi(): MembersApi {
    const sharer = (caller?: string) => {
      if (!caller) throw new AuthError(401, "No caller");
      const peer = this.#peerOf.get(caller);
      const who = this.#authorize(caller, this.config.id, "share", "admin", peer ? { peer } : {});
      if (who.agent !== undefined)
        throw new AuthError(403, `${who.user}'s agent may not share ${this.config.id}`, who.user);
      return who.user;
    };
    const share = async (name: string, level: Level | null, caller?: string) => {
      sharer(caller);
      await this.share(name, level);
    };
    return {
      list: (o) => {
        if (o?.caller) this.#callerSubject(o.caller);
        const { owner, access = {}, people = {} } = this.config;
        return [
          {
            name: this.kv.get<ApplicationName>("listed")?.owner ?? owner,
            level: "admin" as const,
            owner: true as const,
          },
          ...Object.entries(access)
            .filter(([name]) => name !== owner)
            .map(([principal, level]) => ({
              name: Object.hasOwn(people, principal) ? (people[principal] as string) : principal,
              level: levelOf(level),
            }))
            .sort((a, b) => (a.name < b.name ? -1 : 1)),
        ];
      },
      set: (name, level, { caller }) => share(name, levelOf(level), caller),
      remove: (name, { caller }) => share(name, null, caller),
      leave: async ({ caller }) => {
        if (!caller) throw new AuthError(401, "No caller");
        await this.leaveRuntime(caller);
      },
      invites: (o) => {
        if (o?.caller) {
          const { level, user } = this.#callerSubject(o.caller);
          if (level !== "admin")
            throw new AuthError(403, `${user} may not read the invites of ${this.config.id}`, user);
        }
        return this.invites();
      },
      cancelInvite: async (id, { caller }) => void this.cancelInvite(id, sharer(caller)),
      onChange: (listener) => {
        this.#membersListeners.add(listener);
        return () => void this.#membersListeners.delete(listener);
      },
    };
  }

  /** Revokes a token (a grant, an agent's token) and every token narrowed from it. The edge sends
   * the token's revocation in its place, so the token itself never comes here. */
  revoke(token: string | Revocation) {
    const config = this.config;
    const { id, expires } =
      typeof token === "string" ? revocationOf(token, this.#env.AUTH_PUBLIC_KEY) : token;
    if (typeof id !== "string" || !Number.isFinite(expires))
      throw new BadRequest("revoke: a token, or its revocation id and expiry");
    // the ids of tokens expired since are dead: no request can carry them any more
    const now = Date.now();
    const until: Record<string, number> = { ...config.revokedUntil, [id]: expires };
    const live = (r: string) => !(r in until) || (until[r] as number) > now;
    config.revoked = [...(config.revoked ?? []).filter((r) => r !== id && live(r)), id];
    config.revokedUntil = Object.fromEntries(
      config.revoked.filter((r) => r in until).map((r) => [r, until[r] as number]),
    );
    this.kv.put("config", config);
    this.#verified.clear();
    this.#recheckConnections();
    return config.revoked.length;
  }

  /** The last entry-point decisions (debug). */
  audit() {
    return this.#audit;
  }

  // ---- the client surface: every argument and result is cloneable -------------------------

  #handle(uri: string): Adaptable {
    const handle = this.#ws.resolve(uri);
    if (handle instanceof ResourceView) throw new Error(`A view URI has no adapters: ${uri}`);
    return handle;
  }

  async call(uri: string, adapter: string, method: string, args: unknown[] = []) {
    await this.#ready();
    // the debug surface acts as the runtime: a fragment's gateway too, for no caller
    const target = this.#handle(uri).getFor(adapterToken(adapter), undefined) as
      | Record<string, unknown>
      | undefined;
    if (!target) throw new Error(`No adapter "${adapter}" on ${uri}`);
    const fn = target[method];
    if (typeof fn !== "function") throw new Error(`"${adapter}" has no method "${method}"`);
    return await fn.apply(target, args);
  }

  async open(viewUri: string) {
    await this.#ready();
    const view = this.#ws.resolve(viewUri);
    if (!(view instanceof ResourceView)) throw new Error(`Not a view URI: ${viewUri}`);
    return view.open();
  }

  /** A resource's bytes and MIME type, for the content route (./edge), or a range of them with the
   * size of all; undefined when it has none. */
  async readContent(uri: string, range?: { start: number; length: number }) {
    const read = await this.#readContent(uri, range);
    if (read) this.#meter.add({ sent: read.bytes.length });
    return read;
  }

  async #readContent(
    uri: string,
    range?: { start: number; length: number },
  ): Promise<{ bytes: Uint8Array; mime: string; size?: number } | undefined> {
    await this.#ready();
    const resource = this.#ws.resource(uri);
    const mime = resource.mime ?? "application/octet-stream";
    const content = resource.require(Content);
    if (range && content.range) {
      const part = await content.range(range.start, range.length);
      return part && { ...part, mime };
    }
    const bytes = await content.bytes();
    if (!bytes || !range) return bytes && { bytes, mime };
    const { start, length } = range;
    return { bytes: bytes.slice(start, start + length), mime, size: bytes.length };
  }

  /** Writes a resource's bytes, from the content route. */
  async writeContent(uri: string, bytes: Uint8Array) {
    await this.#ready();
    await this.#ws.resource(uri).require(Content).write(bytes);
  }

  /** `key`'s text of `namespace` in the interface language (`Texts`), `english` without one. */
  #t = async (namespace: string, key: string, english: string, params?: object) => {
    const texts = this.#ws.get(Texts);
    if (!texts) return fillParams(english, params);
    return (await texts.translator(namespace))(key, english, params as Record<string, unknown>);
  };

  /** Runs a command a fragment contributed; its reply is JSON (A2UI messages for UI commands). */
  async run(command: string, args: unknown = {}, caller?: string, at?: CallPlace) {
    await this.#ready();
    const c = this.#ws.registry.command(command);
    if (!c) {
      // a command of a fragment removed from this runtime (ADR app-runtimes-and-fragment-instances
      // point 5): its own failure, not an unknown command
      const from = (this.kv.get<string[]>("left") ?? []).find((f) => command.startsWith(`${f}/`));
      if (from)
        throw new CommandFailure(command, {
          code: "contribution-removed",
          message: `"${command}" was contributed by "${from}", which was removed from ${this.config.id}`,
          data: { fragment: from },
        });
      throw new Error(`No command "${command}"`);
    }
    const go = (given: unknown) => c.run(given, caller, undefined, undefined, at);
    return caller && this.#isAgent(caller) ? await this.#asked(c, args, go) : await go(args);
  }

  /** Whether `caller` is an agent's token. One that is no token at all is nobody's: what the call
   * then asks for refuses it. */
  #isAgent(caller: string): boolean {
    try {
      return !!this.principal(caller).agent;
    } catch {
      return false;
    }
  }

  /** Runs, with `go`, a command that an agent calls. Where no policy asks about agents' calls
   * (`AgentGate`), its `confirm: false` is no person's yes: the command asks all the same, and when
   * nobody is there to answer, the failure says what to do. */
  async #asked<R>(command: Command, args: unknown, go: (args: unknown) => Promise<R>): Promise<R> {
    if (this.#ws.registry.has(AgentGate.id)) return await go(args);
    const inputs = (command.input as { properties?: Record<string, unknown> } | undefined)
      ?.properties;
    const unasked =
      !!inputs?.confirm && (args as { confirm?: unknown } | undefined)?.confirm === false;
    try {
      return await go(unasked ? { ...(args as object), confirm: true } : args);
    } catch (e) {
      const nobody =
        e instanceof CommandFailure &&
        (e.code === "nobody-to-ask" || (!!inputs?.confirm && e.code === "unavailable"));
      if (!nobody) throw e;
      const say = (key: "error.unconfirmed" | "error.unconfirmed-by", params?: object) =>
        this.#t(RUNTIME_TEXTS, key, RUNTIME_MESSAGES[key], params);
      const message = [
        await say("error.unconfirmed", { title: command.title ?? command.id }),
        ...(unasked ? [await say("error.unconfirmed-by")] : []),
      ].join(" ");
      throw new CommandFailure(command.id, { code: e.code, message, data: e.data });
    }
  }

  commands() {
    return this.#ws.registry.commands();
  }

  /** The commands exposed to "mcp". */
  #mcpCommands() {
    const registry = this.#ws.registry;
    return registry.commands().flatMap(({ id }) => {
      const c = registry.command(id);
      return c?.expose.includes("mcp") ? [c] : [];
    });
  }

  /** The `mcp`-exposed command a tool name stands for, if any. */
  #tool(name: string) {
    if (!this.kv.get("config")) return undefined;
    const id = commandOfTool(name);
    return this.#mcpCommands().find((c) => c.id === id);
  }

  /** The MCP tools, each with its arguments' schema: every command, or with a `choice` what the
   * workspace's `AgentGate` gives `caller` ("theirs": the client chose nothing). */
  async tools(choice?: ToolsChoice | "theirs", caller?: string) {
    await this.#ready();
    const commands = this.#mcpCommands();
    const gate =
      choice && this.kv.get("config") && this.#ws.registry.has(AgentGate.id)
        ? this.#ws.require(AgentGate)
        : undefined;
    const few = await gate?.tools?.(
      withCaller({ workspace: this.#ws, runtime: this.#runtime }, caller),
      commands,
      choice === "theirs" ? undefined : choice,
    );
    if (!few) return this.#toolsOf(commands);
    return [
      // (the list is short to cost little: the schemas of the results are its larger half)
      ...this.#toolsOf(commands.filter((c) => few.given.includes(c.id))).map(
        ({ outputSchema: _, ...tool }) => tool,
      ),
      {
        name: RUN_TOOL,
        title: "Run a Command",
        description: few.run,
        inputSchema: {
          type: "object" as const,
          properties: {
            command: { type: "string", description: "The command's id (system.files/move)" },
            args: { type: "object", description: "Its arguments, as its `input` says" },
          },
          required: ["command"],
          additionalProperties: false,
        },
      },
    ];
  }

  #toolsOf(commands: readonly Command[]) {
    return commands.map((c) => {
      // MCP has no field for the errors: the declared codes go into the description
      const codes = Object.entries(c.errors ?? {}).map(([code, s]) => {
        const said = (s as { description?: unknown }).description;
        return typeof said === "string" ? `${code} (${said})` : code;
      });
      const output = outputSchemaOf(c.output);
      return {
        name: toolName(c.id),
        ...(c.title ? { title: c.title } : {}),
        description: [
          c.description ?? c.title ?? c.id,
          ...(codes.length ? [`Errors: ${codes.join(", ")}.`] : []),
        ].join(" "),
        inputSchema: c.input ?? { type: "object" },
        ...(output ? { outputSchema: output.schema } : {}),
      };
    });
  }

  /** What an agent is told of this runtime before its first call (`AgentGate`), as `caller`; "" when
   * nothing here says anything. */
  async instructions(caller?: string, choice?: ToolsChoice): Promise<string> {
    await this.#ready();
    if (!this.kv.get("config") || !this.#ws.registry.has(AgentGate.id)) return "";
    const scope = withCaller({ workspace: this.#ws, runtime: this.#runtime }, caller);
    return (await this.#ws.require(AgentGate).instructions?.(scope, choice)) ?? "";
  }

  /** Runs a tool: the arguments are checked against its schema, the workspace's `AgentGate` (if
   * any) passes it, then `run`. With `input`, its caller answers questions in band (MCP's input
   * requests, statewalker/statewalker-root#921, tool-input.ts): a question with no answer yet ends
   * the run with the questions and a sealed state to call again with. `client`: what the agent's
   * program calls itself, for the gate. */
  async tool(
    name: string,
    args: unknown = {},
    caller?: string,
    input?: ToolInput,
    client?: string,
  ): Promise<ToolReply> {
    await this.#ready();
    const command = this.#tool(name);
    if (!command) throw new Error(`Unknown tool "${name}"`);
    // refused before the gate asks anyone to approve it
    const refused = await inputFailure(command, args, this.#t);
    if (refused) throw refused;
    const gate = this.#ws.registry.has(AgentGate.id) ? this.#ws.require(AgentGate) : undefined;
    const go = async (ask?: AskCaller) => {
      // an agent's act, also with its person's own token (`byAgent`)
      const as: CallPlace = { tool: true };
      const scope = withCaller(
        { workspace: this.#ws, runtime: this.#runtime },
        caller,
        ask,
        undefined,
        as,
      );
      const called = { id: command.id, access: command.access };
      const done = await gate?.pass(scope, called, args, clientName(client));
      try {
        return await this.#asked(command, args, (given) =>
          command.run(given, caller, ask, undefined, as),
        );
      } finally {
        done?.();
      }
    };
    // a non-object result goes as `{ result }`, as its `outputSchema` says (tools())
    const wrapped = outputSchemaOf(command.output)?.wrapped ? { wrapped: true as const } : {};
    if (!input) return { result: await go(), ...wrapped };
    const { user, agent } = this.principal(caller);
    const binding = {
      user: user ?? "",
      ...(agent !== undefined ? { agent } : {}),
      call: await callDigest(name, args),
    };
    const key = this.#stateKey();
    let answers: Record<string, QuestionAnswer>;
    try {
      const opened = await openState(key, binding, input);
      answers = opened.answers;
      if (opened.spend) this.#spendState(opened.spend.nonce, opened.spend.until);
    } catch (e) {
      if (e instanceof StateRefused) throw new BadRequest(e.message);
      throw e;
    }
    // the run asks in order: an answered question gets its answer, the first unanswered ones end it
    const asks: Record<string, Question> = {};
    let n = 0;
    const ask: AskCaller = async (question) => {
      const k = questionKey(++n, question);
      const answer = answers[k];
      if (answer) return answer;
      asks[k] = question;
      throw new AnswerAwaited(`Waiting for an answer to "${question.title}"`);
    };
    let result: unknown;
    try {
      result = await go(ask);
    } catch (e) {
      if (!Object.keys(asks).length) throw e;
    }
    // a question asked ends the run, even one whose command caught the stop
    if (!Object.keys(asks).length) return { result, ...wrapped };
    return { asks, state: await sealState(key, binding, answers, Object.keys(asks)) };
  }

  /** Marks a tool call's state used (its nonce, kept until it expires): a state opens once, so an
   * approval runs its write once. Throws `StateRefused` for a state used before. */
  #spendState(nonce: string, until: number) {
    const prefix = "_toolStateSpent/";
    if (this.kv.get(`${prefix}${nonce}`) !== undefined)
      throw new StateRefused("The request state was used already: call the tool again");
    const now = Date.now();
    for (const [k, v] of this.kv.list(prefix)) if (!((v as number) >= now)) this.kv.delete(k);
    this.kv.put(`${prefix}${nonce}`, until);
  }

  /** The key that seals tool calls' states (tool-input.ts), made once and kept with the runtime. */
  #stateKey(): string {
    let key = this.kv.get<string>("_toolStateKey");
    if (!key) {
      key = newStateKey();
      this.kv.put("_toolStateKey", key);
    }
    return key;
  }

  /** The command `id` if it is exposed to "http" (a declared route exposes it). */
  #httpCommand(id: string) {
    if (!this.kv.get("config")) return undefined;
    const c = this.#ws.registry.command(id);
    return c?.expose.includes("http") ? c : undefined;
  }

  /** The command fragment `fragment` declared for route `method` `path`, and the path's
   * parameters. */
  #route(fragment: string, method: string, path: string) {
    if (!this.kv.get("config")) return undefined;
    const registry = this.#ws.registry;
    for (const { id } of registry.commands()) {
      const c = registry.command(id);
      if (!c?.http || c.source !== fragment || c.http.method !== method) continue;
      const params = matchHttpPath(c.http.path, path);
      if (params) return { command: c, params };
    }
    return undefined;
  }

  /** Runs an http-exposed command (`<prefix>/commands/<id>`, or a declared route,
   * `<prefix>/http/<fragment>/<path>`, which the entry turns into its command): the arguments
   * are checked against its schema when it runs (command-checks.ts). */
  async httpCommand(id: string, args: unknown = {}, caller?: string) {
    await this.#ready();
    const command = this.#httpCommand(id);
    if (!command) throw new Error(`No command "${id}" over HTTP`);
    return await command.run(args, caller);
  }

  /** Whether peer `peer` may reach this runtime: a fragment provides `Peers` and admits it. */
  async #admits(peer: string): Promise<boolean> {
    if (!this.kv.get<RuntimeConfig>("config") || this.config.removed) return false;
    await this.#ready();
    const peers = this.#ws.getFor(Peers, undefined);
    return peers ? await peers.admits(peer) : false;
  }

  /** Whether `token` may do `operation` here: the authorizer's answer, without an audit line
   * (what discovery lists). */
  #may(
    token: string,
    name: string,
    operation: string,
    needs: Level,
    extra: { command?: Facts["command"]; peer?: string } = {},
  ): boolean {
    const config = this.kv.get<RuntimeConfig>("config");
    try {
      authorized(token, this.#env.AUTH_PUBLIC_KEY, {
        runtime: name,
        owner: config?.owner ?? "",
        operation,
        needs,
        command: extra.command,
        rights: config?.access ?? {},
        peer: extra.peer,
        revoked: config?.revoked,
      });
      return true;
    } catch {
      return false;
    }
  }

  /** The runtime's OpenAPI document (`<prefix>/.well-known/openapi.json`), filtered to what
   * `token` may call here: the JSON API's methods, the content route, MCP, the http-exposed
   * commands with their schemas, the declared routes and the server halves' fetch. */
  async openapi(name: string, token: string, peer?: string) {
    await this.#ready();
    const config = this.config;
    const { user, teams } = verifyToken(token, this.#env.AUTH_PUBLIC_KEY);
    const owner = user === config.owner || teams.includes(config.owner);
    const may = (operation: string, needs: Level, command?: Facts["command"]) =>
      this.#may(token, name, operation, needs, { command, peer });
    const paths: Record<string, Record<string, unknown>> = {};
    const add = (path: string, method: string, operation: Record<string, unknown>) => {
      paths[path] = { ...paths[path], [method]: { responses: OK, ...operation } };
    };
    const body = (schema: unknown = { type: "object" }) => ({
      required: true,
      content: { "application/json": { schema } },
    });
    const registry = this.#ws.registry;
    const commands = registry.commands().flatMap(({ id }) => registry.command(id) ?? []);
    const runs = (c: (typeof commands)[number]) =>
      may("run", c.access, { id: c.id, access: c.access, expose: c.expose });

    for (const m of API_LISTED) {
      const needs = NEEDS[m];
      if (!needs || (OWNER_ONLY.has(m) && !owner) || !may(OPERATION[m] ?? m, needs)) continue;
      add(`/api/${m}`, "post", { operationId: m, requestBody: body(API_ARGS) });
    }
    if (commands.some(runs))
      add("/api/run", "post", { operationId: "run", requestBody: body(API_ARGS) });
    if (may("read-content", "read"))
      add("/content", "get", { operationId: "readContent", parameters: [URI_PARAM] });
    if (may("write-content", "write"))
      add("/content", "put", { operationId: "writeContent", parameters: [URI_PARAM] });
    if (commands.some((c) => c.expose.includes("mcp") && runs(c)))
      add("/mcp", "post", { operationId: "mcp", summary: "The runtime's MCP server" });
    for (const c of commands) {
      if (!c.expose.includes("http") || !runs(c)) continue;
      const summary = c.title ? { summary: c.title } : {};
      add(`/commands/${c.id}`, "post", {
        operationId: c.id,
        ...summary,
        requestBody: body(c.input),
        responses: commandResponses(c, true),
      });
      if (!c.http) continue;
      const params = c.http.path.split("/").filter((p) => p.startsWith(":"));
      add(
        `/http/${c.source}/${c.http.path.replace(/:([a-zA-Z0-9]+)/g, "{$1}")}`,
        c.http.method.toLowerCase(),
        {
          operationId: `${c.id}@http`,
          ...summary,
          responses: commandResponses(c, false),
          ...(params.length
            ? {
                parameters: params.map((p) => ({
                  name: p.slice(1),
                  in: "path",
                  required: true,
                  schema: { type: "string" },
                })),
              }
            : {}),
        },
      );
    }
    for (const id of this.fragmentIds()) {
      if (!this.#fetches(id)) continue;
      const path = `/fragments/${id}/{path}`;
      const at = { parameters: [PATH_PARAM] };
      if (may("fetch", "read")) add(path, "get", { operationId: `${id}@fetch`, ...at });
      if (may("fetch", "write"))
        for (const m of ["post", "put", "patch", "delete"])
          add(path, m, { operationId: `${id}@fetch-${m}`, ...at });
    }
    const tools = this.#toolsOf(this.#mcpCommands()).filter((t) => {
      const c = this.#tool(t.name);
      return c ? runs(c) : false;
    });
    return {
      openapi: "3.1.0",
      info: { title: name, version: config.application.version },
      servers: [{ url: runtimePrefix(name) }],
      components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
      security: [{ bearer: [] }],
      paths,
      // the runtime's fragment index and the MCP tools the caller may run
      "x-statewalker": {
        fragments: this.fragmentIds().map((id) => {
          const f = this.#catalog.fragments.get(id);
          return { id, version: f?.version ?? "", ...(f?.title ? { title: f.title } : {}) };
        }),
        tools,
      },
    };
  }

  /** What host.json lists of this runtime for a caller who may read it: its id, title,
   * application and links. */
  card() {
    const config = this.config;
    const app = applicationOf(this.#catalog, config.application);
    const prefix = runtimePrefix(config.id);
    return {
      id: config.id,
      // the application's name as its brand gives it (statewalker/statewalker-root#917)
      title: app?.branding?.title ?? app?.title ?? config.id,
      app: { id: config.application.id, version: config.application.version },
      links: {
        self: prefix,
        openapi: `${prefix}/.well-known/openapi.json`,
        mcp: `${prefix}/mcp`,
      },
    };
  }

  /** Whether this runtime has fragment `id` and its server half a `fetch`. */
  #fetches(id: string): boolean {
    if (!this.kv.get("config") || !this.fragmentIds().includes(id)) return false;
    return typeof this.#catalog.fragments.get(id)?.server?.fetch === "function";
  }

  /** A request forwarded to fragment `fragmentId`'s server half (`<prefix>/fragments/<id>/…`):
   * its `fetch`, in its instance, with the envelope of `caller`. */
  async forward(fragmentId: string, request: ForwardedRequest, caller?: string) {
    await this.#ready();
    if (!this.#fetches(fragmentId)) throw new Error(`No server half "${fragmentId}" to fetch`);
    return (await this.#link(this.config.id, fragmentId)(
      "fetch",
      [request],
      caller,
    )) as ForwardedResponse;
  }

  /** A declared route, as the edge passes it; `entry` resolves it to `httpCommand`. */
  httpRoute(fragment: string, method: string, path: string, args: object = {}, caller?: string) {
    const found = this.#route(fragment, method, path);
    if (!found) throw new Error(`No route ${method} ${fragment}/${path}`);
    return this.httpCommand(found.command.id, { ...args, ...found.params }, caller);
  }

  /** The client halves of this runtime's fragments: what the page imports. A compiled-in
   * fragment's is a file of the page's build (devkit build.ts); an installed archive's is read with
   * `clientHalf`, at an address that names its hash, so an upgrade changes it. */
  async clientModules(): Promise<ClientModuleInfo[]> {
    const fragments = this.fragmentIds()
      .map((id) => this.#catalog.fragments.get(id))
      .filter((f) => f?.client);
    return Promise.all(
      fragments.map(async (fragment) => {
        const { id, client } = fragment as AnyFragment;
        const components = client?.components ?? [];
        const { hash, styles } = await this.#clientHashes(id);
        return hash
          ? {
              id,
              module: `archives/${id}/${hash}.js`,
              hash,
              ...(styles ? { styles } : {}),
              components,
            }
          : { id, module: `fragments/${id}.js`, components };
      }),
    );
  }

  /** The code of installed fragment `id`'s client half, or its styles, whose hash is `hash`: only
   * of an archive this runtime has installed now. */
  async clientHalf(id: string, hash: string): Promise<string> {
    const half = await this.#archivedClient(id);
    const found = [half, half?.styles].find((file) => file?.hash === hash);
    if (!found)
      throw new BadRequest(`No client half ${id}@${hash} is installed in ${this.config.id}`);
    return found.code;
  }

  /** The client half of the archive installed as `id`, on a host that runs archives' code. */
  async #archivedClient(id: string) {
    const { owner, resolved } = this.config;
    const archive = Object.hasOwn(resolved ?? {}, id) ? resolved?.[id]?.archive : undefined;
    if (!this.#repository || !archive) return undefined;
    return (await this.#store()?.call("client", [owner, id, archive])) as
      | ArchivedClient
      | undefined;
  }

  /** The hashes of installed client halves and of their styles (none of an archive without), by
   * archive: an archive never changes. */
  #knownHashes = new Map<string, { hash?: string; styles?: string }>();

  async #clientHashes(id: string): Promise<{ hash?: string; styles?: string }> {
    const archive = this.config.resolved?.[id]?.archive;
    if (!this.#repository || !archive) return {};
    const known = this.#knownHashes.get(archive);
    if (known) return known;
    const half = await this.#archivedClient(id);
    const hashes = { hash: half?.hash, styles: half?.styles?.hash };
    this.#knownHashes.set(archive, hashes);
    return hashes;
  }

  async adapters(uri: string) {
    await this.#ready();
    const handle = this.#ws.resolve(uri);
    return (handle instanceof ResourceView ? handle.resource : handle).list();
  }

  async setting(uri: string, key: string) {
    await this.#ready();
    return this.#handle(uri).require(Settings).resolve(key);
  }

  async setSetting(uri: string, key: string, value: unknown) {
    await this.#ready();
    return this.#handle(uri).require(Settings).set(key, value);
  }

  /** The perspectives of the workspace: its own application's first, then those of the applications
   * installed into it. */
  #perspectives(): Perspective[] {
    const config = this.config;
    return perspectivesOf(
      this.#resolve(config).application,
      this.fragmentIds(config).flatMap((id) => this.#catalog.fragments.get(id) ?? []),
      this.#ws.registry,
    );
  }

  async describe() {
    await this.#ready();
    const listed = await this.register();
    const config = this.config;
    const resolved = this.#resolve(config);
    const upgrade = this.#upgrade(config);
    const app = resolved.application;
    const perspectives = this.#perspectives();
    return {
      ...config,
      // its ID and name among the applications of its host (statewalker/statewalker-root#1360)
      ...(listed ? { listed } : {}),
      resolved: config.resolved ?? {},
      // the set of archives installed from the store ("": the compiled-in catalog alone)
      repository: await repositoryVersion(config.resolved ?? {}),
      // the application's brand, as its page shows it (statewalker-platform#333)
      branding: { title: app.title ?? app.id, ...app.branding },
      // how its page is arranged (statewalker/statewalker-root#1212)
      ...(app.frame ? { frame: app.frame } : {}),
      // the views its page opens when it starts (statewalker-platform#340)
      layout: [
        ...(app.layout ?? []),
        ...this.fragmentIds(config).flatMap(
          (id) => this.#catalog.fragments.get(id)?.application?.layout ?? [],
        ),
      ],
      // the places its views are grouped in, with those this runtime can show
      ...(perspectives[0] && (app.places?.length || perspectives.length > 1)
        ? { places: perspectives[0].places }
        : {}),
      // with several, or one of their own, each person chooses one
      perspectives,
      mounts: this.#allMounts(),
      projects: config.projects ?? [],
      fragments: this.fragmentIds(config),
      features: resolved.features,
      required: Object.fromEntries(resolved.required),
      ...(upgrade ? { upgrade } : {}),
      sidecars: this.sidecarIds(config),
      proposals: this.#proposals(),
      backends: filesBackends(),
      wakes: this.wakes,
      links: this.links,
    };
  }

  /** Everything stored, as the host's disk holds it (debug: the checks that no secret is kept). */
  dump() {
    return Object.fromEntries(this.kv.list());
  }

  // ---- what every app runtime provides (platform.md: "by default the Application Runtime
  // registers adapters, allowing to access the user's profile, settings, vault") -------------

  /** `workspace`: the one being assembled, read once something is set. */
  #runtimeAdapters(registry: Registry, config: RuntimeConfig, workspace: () => Workspace): void {
    const kv = this.kv;
    const catalog = this.#catalog;
    // the runtime's own texts, in English (command-checks.ts): packs translate them
    registry.addMessages({
      locale: "en",
      namespace: RUNTIME_TEXTS,
      source: "runtime",
      owner: true,
      messages: RUNTIME_MESSAGES,
    });
    const profile = () => this.#env.PROFILE.getByName(config.owner);
    const profileWrite = (caller: string | undefined) => this.#profileWrite(caller);
    const resolved = this.#resolve(config);
    const app = resolved.application;
    const features = resolved.features.map((id) => catalog.features.get(id) as Feature);
    // its own application's defaults, then those of the applications installed into it
    const defaults = {
      ...Object.assign(
        {},
        ...[...resolved.included, ...resolved.required.keys()]
          .reverse()
          .map((id) => catalog.fragments.get(id)?.application?.settings),
      ),
      ...app.settings,
    } as Record<string, unknown>;

    // Settings, by precedence: (a project's, system.files) > mount > workspace (this runtime) > user profile > application
    // > its features (in the order they are included) > fragment default. Keys are "<fragment-id>/<key>". `resolve` tells where a value came from.
    // a setting set here: any open view may read it (the explorer's hidden files, the default
    // editor, the language, the theme), so every one reloads, as after a change of the
    // configuration; a view type need not declare it (`on`)
    const changed = (key: string) => {
      workspace().publish(SettingChanged, { key });
      void this.#hub?.then(async (hub) => {
        for (const id of await hub.list()) void hub.reload(id);
      });
    };
    const fragmentDefault = (key: string) => {
      const slash = key.indexOf("/");
      return catalog.fragments.get(key.slice(0, slash))?.settings?.[key.slice(slash + 1)];
    };
    // A renamed setting's old keys (its spec's `was`, #291): a scope with no value under the key
    // reads the first of them that has one; a write there moves the value to the key.
    const keysOf = (key: string): [string, ...string[]] => {
      const was = registry.settings().settings.find((s) => s.key === key)?.was;
      if (!was?.length) return [key];
      const id = key.slice(0, key.indexOf("/"));
      return [key, ...was.map((w) => `${id}/${w}`)];
    };
    const firstOf = async (key: string, read: (key: string) => unknown) => {
      for (const k of keysOf(key)) {
        const value = await read(k);
        if (value !== undefined) return value;
      }
      return undefined;
    };
    const getUser = (key: string) => firstOf(key, (k) => profile().call("getSetting", [k]));
    const setUser = async (key: string, value: unknown) => {
      const [own, ...old] = keysOf(key);
      await profile().call("setSetting", [own, value]);
      for (const k of old) await profile().call("setSetting", [k, null]);
    };
    const put = (prefix: string, key: string, value: unknown) => {
      const [own, ...old] = keysOf(key);
      if (value == null) kv.delete(`${prefix}${own}`);
      else kv.put(`${prefix}${own}`, value);
      for (const k of old) kv.delete(`${prefix}${k}`);
    };
    const get = (prefix: string, key: string) => firstOf(key, (k) => kv.get(`${prefix}${k}`));
    const workspaceSettings: SettingsApi = {
      async resolve(key) {
        const own = await get("settings/workspace/", key);
        if (own !== undefined) return { value: own, from: "workspace" };
        const fromProfile = await getUser(key);
        if (fromProfile !== undefined) return { value: fromProfile, from: "profile" };
        if (defaults[key] !== undefined) return { value: defaults[key], from: "application" };
        const feature = features.find((f) => f.settings?.[key] !== undefined);
        if (feature) return { value: feature.settings?.[key], from: "feature" };
        return { value: fragmentDefault(key), from: "fragment" };
      },
      get: async (key) => (await workspaceSettings.resolve(key)).value,
      async set(key, value, scope = "workspace", options) {
        if (scope === "user") {
          // the owner's profile: only under the owner's own token (#185)
          profileWrite(options?.caller);
          await setUser(key, value);
          return changed(key);
        }
        if (scope !== "workspace") throw new Error(`No ${scope} here: set it on a ${scope}`);
        put("settings/workspace/", key, value);
        changed(key);
      },
      async inspect(key) {
        return {
          default: fragmentDefault(key),
          application: defaults[key],
          feature: features.find((f) => f.settings?.[key] !== undefined)?.settings?.[key],
          user: await getUser(key),
          workspace: await get("settings/workspace/", key),
        };
      },
    };
    registry.add({
      id: Settings.id,
      level: "workspace",
      source: "runtime",
      create: () => workspaceSettings,
    });
    registry.add({
      id: Settings.id,
      level: "mount",
      source: "runtime",
      create: (handle) => {
        const name = (handle as unknown as { name: string }).name;
        const settings: SettingsApi = {
          async resolve(key) {
            const own = await get(`settings/mount/${name}/`, key);
            return own !== undefined
              ? { value: own, from: "mount" }
              : workspaceSettings.resolve(key);
          },
          get: async (key) => (await settings.resolve(key)).value,
          async set(key, value, scope = "mount", options) {
            // "project" on a mount: its own settings, as before; removed after the next release
            if (scope === "mount" || scope === "project") {
              put(`settings/mount/${name}/`, key, value);
              changed(key);
            } else await workspaceSettings.set(key, value, scope, options);
          },
          async inspect(key) {
            return {
              ...(await workspaceSettings.inspect(key)),
              mount: await get(`settings/mount/${name}/`, key),
            };
          },
        };
        return settings;
      },
    });

    // The view hub, for fragments: publish, reload, close.
    const userOf = (caller?: string) => (caller ? this.principal(caller).user : undefined);
    /** `target` as `caller` may name it: a view whose id names what they may not read is not there
     * for them. */
    const seen = (target: ViewTarget, caller?: string): ViewTarget => {
      const visible = caller ? this.#frameAccess(caller) : undefined;
      return isSlotTarget(target) && !this.#shows(target.in, visible)
        ? { ...target, in: "" }
        : target;
    };
    registry.add({
      id: Views.id,
      level: "workspace",
      source: "runtime",
      create: () => ({
        open: async (ref: ViewRef, at?: CallPlace) => this.#hubNow().openAt(ref, at),
        shown: (id: string, command: string) => this.#hubNow().shownBy(id, command),
        admit: async (
          target: ViewTarget,
          { command, args, caller }: { command: string; args: unknown; caller?: string },
          at?: CallPlace,
        ) => {
          const hub = await this.#views();
          const { title } = registry.command(command) ?? {};
          return hub.admit(seen(target, caller), { command, args, title }, userOf(caller), at);
        },
        show: async (
          {
            command,
            args,
            result,
            caller,
          }: { command: string; args: unknown; result: unknown; caller?: string },
          target: ViewTarget,
          at?: CallPlace,
        ) => {
          const known = registry.command(command);
          // an answer of another shape (an older version's, cut on its way) can't be drawn
          if (!known || (known.output && validate(known.output, result).length)) return undefined;
          const hub = await this.#views();
          const call = { command, args, title: known.title };
          return hub.show(call, result, seen(target, caller), userOf(caller), at);
        },
        fill: async (target: SlotTarget, { caller, go }: { caller?: string; go?: boolean }) => {
          const hub = await this.#views();
          const as = withCaller({ workspace: this.#ws, runtime: this.#runtime }, caller);
          return hub.fill(seen(target, caller) as SlotTarget, userOf(caller), {
            go,
            sees: (id) => this.#shows(id, caller ? this.#frameAccess(caller) : undefined),
            known: (id) => registry.command(id),
            run: (id, args, target) => as.runtime.run({ id } as never, args as never, { target }),
          });
        },
        reload: async (id: string) => this.#hubNow().reloadAll(id),
        close: (id: string) => this.#hubNow().remove(id),
        list: async () => this.#hubNow().list(),
        get: async (id: string) => this.#hubNow().get(id),
        update: async (
          id: string,
          fields: Record<string, unknown>,
          options?: { copies?: boolean },
        ) => this.#hubNow().update(id, fields, options),
        keepState: async (
          view: string,
          state: ViewState,
          { caller, page }: { caller?: string; page?: string },
        ) => (await this.#views()).keepState(view, state, userOf(caller), page),
        openStates: async ({ caller }: { caller?: string }) =>
          (await this.#views()).openStates(userOf(caller)),
        moveUnsaved: async (from: string, to?: string) => this.#hubNow().moveUnsaved(from, to),
        moveStates: async (from: string, to: string) => (await this.#views()).moveStates(from, to),
        connections: (user?: string) => this.#hubObject?.connectionsOf(user) ?? 0,
        serves: (page: string, user?: string) => this.#hubObject?.serves(page, user) ?? false,
        // what each member may see, under every token their connections hold: the tokens stay
        // here, never handed to a fragment (#415)
        members: () =>
          (this.#hubObject?.members() ?? []).map(({ user, callers }) => {
            const of = callers.map((caller) => {
              try {
                return this.#callerAccess(caller);
              } catch {
                return () => "hidden" as const;
              }
            });
            return {
              user,
              sees: (uri: string) => of.length > 0 && of.every((at) => at(uri) !== "hidden"),
            };
          }),
      }),
    });

    // Storages pages hold (page-opfs, page-local), reached over the page's connection.
    registry.add({
      id: PageFiles.id,
      level: "workspace",
      source: "runtime",
      create: () => ({
        call: (spec: FilesSpec, method: string, args: unknown[]) =>
          this.#pageFiles.call(spec, method as never, args),
      }),
    });

    // The commands that failed lately, each member's own (failed-runs.ts).
    const mine = (o: { caller?: string }) => (o.caller ? this.principal(o.caller).user : "");
    registry.add({
      id: FailedCommands.id,
      level: "workspace",
      source: "runtime",
      create: (): FailedCommandsApi => ({
        list: (o) => this.#failedRuns.list(mine(o)),
        clear: (o) => this.#failedRuns.clear(mine(o), o.id),
        subscribe: (listener) => this.#failedRuns.subscribe(listener),
      }),
    });

    // The vault: the profile keeps it sealed; a page seals and unseals (page-files.ts),
    // and a secret unsealed for this runtime stays in its memory.
    /** Whose secret `key` is ("<fragment id>/…"), as the person knows it. */
    const ownerOf = (key: string) => {
      const title = this.#catalog.fragments.get(key.slice(0, key.indexOf("/")))?.title;
      return title ? { by: title } : {};
    };
    const secret = (key: string) => {
      let value = this.#secrets.get(key);
      if (!value) {
        value = (async () => {
          const header = (await profile().call("vaultHeader", [])) as VaultHeader | undefined;
          const sealed = (await profile().call("vaultGet", [key])) as Sealed | undefined;
          if (!header || !sealed) throw new Error(`No secret "${key}" in the vault`);
          const answer = await this.#pageFiles.vault({
            op: "unseal",
            header,
            sealed,
            ...ownerOf(key),
          });
          return (answer as { value: unknown }).value;
        })();
        this.#secrets.set(key, value);
        value.catch(() => this.#secrets.delete(key)); // locked now: ask again next time
      }
      return value;
    };
    const fill = async (value: unknown): Promise<unknown> => {
      if (isVaultRef(value)) return secret(value.slice("vault:".length));
      if (Array.isArray(value)) return Promise.all(value.map(fill));
      if (value && typeof value === "object")
        return Object.fromEntries(
          await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await fill(v)])),
        );
      return value;
    };
    const vault: VaultApi = {
      keys: async () => (await profile().call("vaultKeys", [])) as string[],
      sealed: (key) => profile().call("vaultGet", [key]),
      put: async (key, value, options) => {
        profileWrite(options?.caller);
        const header = ((await profile().call("vaultHeader", [])) ?? undefined) as
          | VaultHeader
          | undefined;
        const answer = (await this.#pageFiles.vault({
          op: "seal",
          header,
          value,
          ...ownerOf(key),
        })) as Extract<VaultAnswer, { sealed: Sealed }>;
        if (answer.header) await profile().call("vaultCreate", [answer.header]);
        await profile().call("vaultPut", [key, answer.sealed]);
        this.#secrets.set(key, Promise.resolve(value));
        return vaultRef(key);
      },
      fill: (value) => fill(value) as never,
      remove: async (key, options) => {
        profileWrite(options?.caller);
        this.#secrets.delete(key);
        await profile().call("vaultDelete", [key]);
      },
    };
    registry.add({ id: Vault.id, level: "workspace", source: "runtime", create: () => vault });

    // The caller's access list and path rules, for code that reaches storages or writes content
    // for a caller (fragments/system.files/ops.ts guards a project's FilesApi with it).
    const access: AccessApi = {
      of: ({ caller, defaults }) => this.#callerAccess(caller, defaults),
      ofMember: (user) => {
        const subject = this.#subject(user, this.#teamsOf(user));
        return this.#accessOf(subject) ?? this.#levelOnly(subject);
      },
      who: ({ caller }) => {
        if (!caller) return undefined;
        try {
          const { user, level } = this.principal(caller);
          return { user, level };
        } catch (e) {
          if (e instanceof AuthError) return undefined;
          throw e;
        }
      },
      assert: (uri, need, { caller }) => {
        if (!caller) return;
        this.#check(this.#callerAccess(caller), uri, need);
        if (need === "write" && access.who?.({ caller })) this.#writes(uri, this.principal(caller));
      },
      writer: (uri) => {
        const note = this.#writing.get(uri);
        this.#writing.delete(uri);
        if (!note || Date.now() - note.at >= WRITING_MS) return undefined;
        const { at: _, ...writer } = note;
        return writer;
      },
      covers: (from, to) =>
        shownSources(this.#shown(), from).every((uri) =>
          covers(this.#rules(), this.#defaults(), uri, to),
        ),
      hides: (from, folder) =>
        shownSources(this.#shown(), from).some((uri) =>
          hidesWithin(this.#rules(), this.#defaults(), uri, folder),
        ),
      // a command run in process for a caller: the entry's checks for `run` (#345)
      run: async (command, args, { caller }, go) => {
        if (!caller) return go();
        const level = command.access ?? "write";
        const peer = this.#peerOf.get(caller);
        const who = this.#authorize(caller, this.config.id, "run", level, {
          command: { id: command.id, access: level, expose: command.expose ?? [] },
          ...(peer ? { peer } : {}),
        });
        const at = this.#accessFor(who);
        if (!at) return go();
        for (const uri of urisIn(args)) this.#check(at, uri, "read", who.user);
        const value = await go();
        const out = redact(value, (uri) => at(uri) !== "hidden");
        if (out === undefined && value !== undefined) throw new AuthError(404, "Not found");
        return out as typeof value;
      },
    };
    registry.add({ id: Access.id, level: "workspace", source: "runtime", create: () => access });

    // The access list, for the commands and views that show and change it (system.members).
    const members = this.#membersApi();
    registry.add({ id: Members.id, level: "workspace", source: "runtime", create: () => members });

    // The fragments, for the commands that show, install and remove them (system.fragments).
    const fragments = this.#fragmentsApi();
    registry.add({
      id: Fragments.id,
      level: "workspace",
      source: "runtime",
      create: () => fragments,
    });

    // The job index (statewalker/statewalker-root#880): the jobs a caller sees, follows, cancels.
    const jobs = this.#jobsApi();
    registry.add({ id: Jobs.id, level: "workspace", source: "runtime", create: () => jobs });

    // The host's public addresses (statewalker/statewalker-root#1166).
    const addresses = this.#addressesApi();
    registry.add({
      id: PublicAddresses.id,
      level: "workspace",
      source: "runtime",
      create: () => addresses,
    });
  }
}
