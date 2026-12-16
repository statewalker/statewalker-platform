// PROTOTYPE: the app runtime: one per <user>/<name>, defines one workspace.
//
// Stored state (its "runtime configuration"), plain JSON in its kv:
//   config = { id, owner, application: { id, version }, overlay: { add: [], exclude: [] },
//              projects: [{ name, files?: { backend, root | handle } }] }   ("notes" = { name: "notes" })
//   settings/workspace/<fragment>/<key>, settings/project/<name>/<fragment>/<key>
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
// Simplified (NOTES.md §3): fragment code is bundled with the runtime, so wake just re-runs
// `contribute` (no stored contribution snapshots, no stand-ins); no versions resolution. A change
// of fragments (create, install, remove) assembles the new registry first and saves the
// configuration only if it holds together (no taken command id, every `requires` provided).
// One generic call surface for clients: call(uri, adapter, method, args), open(viewUri) and
// run(command, args).
//
// The app runtime is also the VIEW HUB (src/views, NOTES.md §11): fragments publish view objects
// through the `Views` adapter, and `serve(port)` serves them to one subscriber connection (a
// WebSocket to this Durable Object, a MessagePort in process). The hub's objects are stored as
// refs and field values (kv "views") and reopened on the first connection or command after a wake.
//
// Clients attach (statewalker/statewalker-root#739): `attach` gives them the snapshot they build
// their own Workspace from (@statewalker/core.kernel's client.ts), and `serveEvents` pushes each
// `resource-changed` of this runtime's workspace to their events connections.

import {
  AuthError,
  authorize,
  authorizeProfileWrite,
  type Facts,
  type Level,
  revocationId,
  verifyToken,
} from "@statewalker/core.access";
import type { Adaptable, Catalog } from "@statewalker/core.kernel";
import {
  Content,
  checkRequires,
  commandOfTool,
  contribute,
  isVaultRef,
  MAX_TOOL_NAME,
  PageFiles,
  type Principal,
  type ProjectDeclaration,
  Registry,
  ResourceView,
  type RuntimeApi,
  type RuntimeEvent,
  Settings,
  type SettingsApi,
  snapshotOf,
  toolName,
  Vault,
  type VaultApi,
  Views,
  validate,
  vaultRef,
  Workspace,
} from "@statewalker/core.kernel";
import type { FilesSpec } from "@statewalker/core.runtime-storage";
import {
  type FramePort,
  filesBackends,
  type Kv,
  PageFilesHub,
  sqlKv,
} from "@statewalker/core.runtime-storage";
import type { Sealed, VaultAnswer, VaultHeader } from "@statewalker/core.vault";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { type Port, RuntimeViews, type ViewRef } from "../views/runtime-views.ts";
import type { Env } from "./env.ts";

type ViewSnapshot = ReturnType<RuntimeViews["snapshot"]>;

export interface RuntimeConfig {
  id: string;
  owner: string;
  application: { id: string; version: string };
  overlay: { add: string[]; exclude: string[] };
  projects: (string | ProjectDeclaration)[];
  /** Who else may use it, and how (the owner holds "admin"): the authorizer's `right` facts. */
  access?: Record<string, Level>;
  /** Revoked tokens' ids (a grant to a peer, an agent's token): `revoke`. */
  revoked?: string[];
}

/** What a public method needs (@statewalker/core.access): its operation's name and level. */
const NEEDS: Record<string, Level> = {
  attach: "read",
  describe: "read",
  commands: "read",
  tools: "read",
  clientModules: "read",
  readContent: "read",
  writeContent: "write",
  create: "admin",
  install: "admin",
  remove: "admin",
  share: "admin",
  revoke: "admin",
};
const OPERATION: Record<string, string> = {
  readContent: "read-content",
  writeContent: "write-content",
};

/** The connections a runtime serves: its view hub, an attached client's events, a page's
 * storages. */
export type ConnectionKind = "runtime" | "events" | "storage";

interface EventsConnection {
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
export type EntryReply = { value: unknown } | { status: 401 | 403 | 404; error: string };

export { commandOfTool, MAX_TOOL_NAME, toolName };

export interface CreateOptions {
  id: string;
  owner: string;
  application: string;
  overlay?: { add?: string[]; exclude?: string[] };
  projects?: (string | ProjectDeclaration)[];
}

interface Active {
  registry: Registry;
  workspace: Workspace;
}

/** The profile setting that holds the user's mounts. */
export const USER_MOUNTS = "runtime/mounts";

const nameOf = (p: string | ProjectDeclaration) => (typeof p === "string" ? p : p.name);

/** A project on a storage outside this runtime: the user's. A runtime's own database storage
 * (sqlite, the default) holds this runtime's files only, so it stays in its configuration. */
const isUserMount = (p: string | ProjectDeclaration): p is ProjectDeclaration =>
  typeof p !== "string" && !!p.files && (p.files as { backend?: string }).backend !== "sqlite";

export class RuntimeCell {
  readonly kv: Kv;
  readonly wakes: number;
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
  #mounts: ProjectDeclaration[] | undefined;
  /** Secrets unsealed for this runtime, by vault key: in memory only, gone at sleep. */
  #secrets = new Map<string, Promise<unknown>>();
  /** The attached clients' events connections (`serveEvents`): each one's sender, and who it is
   * for (checked again when access is taken back: `share`, `revoke`). */
  #events = new Map<(event: RuntimeEvent) => void, EventsConnection>();
  /** The last entry-point decisions (in memory; a real host ships them to its logs). */
  #audit: AuditLine[] = [];
  #runtime: RuntimeApi = {
    addProject: async (declaration, o) => void (await this.addProject(declaration, o?.caller)),
    removeProject: async (name, o) => void (await this.removeProject(name, o?.caller)),
    updateProject: async (name, patch, o) =>
      void (await this.updateProject(name, patch, o?.caller)),
    run: async (command, args) => (await this.run(command.id, args)) as never,
    backends: filesBackends,
    principal: (o) => this.principal(o?.caller),
  };

  constructor(storage: DoSqlStorage, env: Env, catalog: Catalog) {
    this.kv = sqlKv(storage.sql);
    this.#env = env;
    this.#catalog = catalog;
    this.wakes = (this.kv.get<number>("_wakes") ?? 0) + 1;
    this.kv.put("_wakes", this.wakes);
  }

  // ---- lifecycle --------------------------------------------------------------------------

  create({ id, owner, application, overlay = {}, projects = ["notes"] }: CreateOptions) {
    if (this.kv.get("config")) throw new Error(`App runtime ${id} exists`);
    const app = this.#catalog.applications.get(application);
    if (!app) throw new Error(`No application "${application}"`);
    const config: RuntimeConfig = {
      id,
      owner,
      application: { id: app.id, version: app.version },
      overlay: { add: overlay.add ?? [], exclude: overlay.exclude ?? [] },
      projects,
    };
    this.#commit(config);
    return config;
  }

  get config(): RuntimeConfig {
    const config = this.kv.get<RuntimeConfig>("config");
    if (!config) throw new Error("App runtime not created");
    return config;
  }

  fragmentIds(config: RuntimeConfig = this.config): string[] {
    const app = this.#catalog.applications.get(config.application.id);
    if (!app) throw new Error(`No application "${config.application.id}"`);
    return [...app.fragments, ...config.overlay.add].filter(
      (id) => !config.overlay.exclude.includes(id),
    );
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
    this.#active ??= this.#assemble(this.config);
    return this.#active.workspace;
  }

  /** The registry and workspace a configuration gives; throws if its fragments do not fit. */
  #assemble(config: RuntimeConfig): Active {
    const registry = new Registry();
    const workspace = new Workspace({
      id: config.id,
      registry,
      projects: [...config.projects, ...this.#userMounts(config)],
    });
    this.#runtimeAdapters(registry, config);
    const runtime = this.#runtime;
    const fragments = [...this.fragmentIds(config), ...this.sidecarIds(config)].map((id) => {
      const fragment = this.#catalog.fragments.get(id);
      if (!fragment) throw new Error(`No fragment "${id}"`);
      return fragment;
    });
    for (const fragment of fragments)
      contribute(registry, fragment, this.#link(config.id, fragment.id), { workspace, runtime });
    checkRequires(registry, fragments);
    workspace.onChange((uri) => {
      if (this.#active?.workspace !== workspace) return;
      void this.#hub?.then((hub) => hub.resourceChanged(uri));
      for (const send of this.#events.keys()) send({ type: "resource-changed", uri });
    });
    return { registry, workspace };
  }

  /** Assemble, then save: a configuration that does not fit is never stored. */
  #commit(config: RuntimeConfig): void {
    const active = this.#assemble(config);
    this.kv.put("config", config);
    this.#active = active;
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
  #userMounts(config: RuntimeConfig = this.config): ProjectDeclaration[] {
    const own = config.projects.map((p) => (typeof p === "string" ? { name: p } : p));
    const names = new Set(own.map((p) => p.name));
    const points = new Set(own.map((p) => p.mountPoint ?? p.name));
    return (this.#mounts ?? []).filter(
      (m) => !names.has(m.name) && !points.has(m.mountPoint ?? m.name),
    );
  }

  /** Every project: its own, then the user's. */
  #projects(): (string | ProjectDeclaration)[] {
    return [...this.config.projects, ...this.#userMounts()];
  }

  async #readMounts(): Promise<ProjectDeclaration[]> {
    return ((await this.#profile().call("getSetting", [USER_MOUNTS])) ??
      []) as ProjectDeclaration[];
  }

  async #writeMounts(mounts: ProjectDeclaration[]): Promise<void> {
    await this.#profile().call("setSetting", [USER_MOUNTS, mounts.length ? mounts : null]);
    this.#mounts = mounts;
  }

  /** Reads the user's mounts once a wake (before anything uses the workspace). */
  async #ready(): Promise<void> {
    if (!this.#mounts) await this.#refreshMounts();
  }

  /** Reads the user's mounts again (another runtime of theirs may have changed them) and mounts
   * or unmounts what changed; the open views reload. */
  async #refreshMounts(): Promise<void> {
    const mounts = await this.#readMounts();
    const before = JSON.stringify(this.#mounts ?? []);
    this.#mounts = mounts;
    if (!this.#active || before === JSON.stringify(mounts)) return; // assembled with them later
    const ws = this.#active.workspace;
    const own = new Set(this.config.projects.map(nameOf));
    const wanted = new Map(this.#userMounts().map((m) => [m.name, m]));
    for (const p of ws.projects())
      if (!own.has(p.name) && !wanted.has(p.name)) ws.removeProject(p.name);
    for (const m of wanted.values()) {
      const current = ws.projects().find((p) => p.name === m.name);
      if (current && JSON.stringify(current.options) === JSON.stringify(m)) continue;
      if (current) ws.removeProject(m.name);
      ws.addProject(m);
    }
    void this.#hub?.then(async (hub) => {
      for (const id of await hub.list()) void hub.reload(id);
    });
  }

  // ---- the view hub -----------------------------------------------------------------------

  /** The hub, reopened from the stored snapshot on first use after a wake. */
  #views(): Promise<RuntimeViews> {
    this.#hub ??= (async () => {
      const self = this;
      const hub = new RuntimeViews((type) => this.#active?.registry.viewType(type), {
        get workspace() {
          return self.#ws;
        },
        runtime: this.#runtime,
      });
      this.#hubObject = hub;
      await this.#ready(); // the user's mounts, before the views reopen on them
      this.#ws; // assemble before the first load
      await hub.restore(this.kv.get<ViewSnapshot>("views") ?? []);
      const save = () => this.kv.put("views", hub.snapshot());
      save();
      // Refs and unsaved typing: stored whenever the snapshot may change, a save that covered
      // typing included (it changes no field: the hub's events alone would miss it).
      hub.subscribeSnapshot(save);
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
    port.addEventListener("message", (e) => (deliver ? deliver(e) : queued.push(e)));
    port.start?.();
    if (this.#mounts) void this.#refreshMounts(); // a new connection sees the user's mounts now
    let stop: (() => void) | undefined;
    let stopped = false;
    void this.#views().then((hub) => {
      if (stopped) return;
      stop = hub.serve(
        {
          postMessage: (data) => port.postMessage(data),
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
    });
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /** The storages pages hold, served over their storage connections. */
  #pageFiles = new PageFilesHub();

  /** Serves one page's storage connection (@statewalker/core.runtime-storage's page-files.ts); returns what stops it. */
  serveStorage(port: FramePort): () => void {
    return this.#pageFiles.serve(port);
  }

  /** Serves one attached client's events connection: each `RuntimeEvent`, a JSON frame. `as`:
   * whom `admit` let in (its token is checked again when access is taken back); `close`: how to
   * close the connection then. Returns what stops it. Frames from the client are ignored. */
  serveEvents(
    port: { postMessage(data: string): void },
    as?: { token: string },
    close?: () => void,
  ): () => void {
    const send = (event: RuntimeEvent) => {
      try {
        port.postMessage(JSON.stringify(event));
      } catch {
        this.#events.delete(send); // a closed connection
      }
    };
    this.#events.set(send, { token: as?.token, close });
    return () => void this.#events.delete(send);
  }

  /** Access was taken back: the events connections whose token no longer holds are closed. */
  #recheckEvents(): void {
    const name = this.config.id;
    for (const [send, { token, close }] of this.#events) {
      if (token === undefined) continue; // in process, unchecked (the tests' own `connect`)
      try {
        this.#authorize(token, name, "events", "read");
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

  /** What a client builds its Workspace from (@statewalker/core.kernel's `attachWorkspace`): the
   * projects, the registry's providers and commands as data, the client halves. */
  async attach() {
    await this.#ready();
    return snapshotOf(this.#ws.registry, {
      id: this.config.id,
      projects: this.#projects(),
      clients: this.clientModules(),
    });
  }

  /** The surfaces the hub serves (for logs and checks). */
  async views() {
    return (await this.#views()).snapshot();
  }

  #link(runtimeId: string, fragmentId: string) {
    return (method: string, args: unknown[]) => {
      this.links[fragmentId] = (this.links[fragmentId] ?? 0) + 1;
      return this.#env.FRAGMENT.getByName(`${runtimeId}/${fragmentId}`).call("invoke", [
        runtimeId,
        fragmentId,
        method,
        args,
      ]);
    };
  }

  install(fragmentId: string) {
    const config = structuredClone(this.config);
    if (!this.#catalog.fragments.has(fragmentId)) throw new Error(`No fragment "${fragmentId}"`);
    if (this.fragmentIds(config).includes(fragmentId)) return this.fragmentIds(config);
    config.overlay.exclude = config.overlay.exclude.filter((id) => id !== fragmentId);
    // a sidecar comes back with its main fragment; any other is added
    if (
      !this.fragmentIds(config).includes(fragmentId) &&
      !this.sidecarIds(config).includes(fragmentId)
    )
      config.overlay.add.push(fragmentId);
    this.#commit(config);
    return this.fragmentIds(config);
  }

  remove(fragmentId: string) {
    const config = structuredClone(this.config);
    config.overlay.add = config.overlay.add.filter((id) => id !== fragmentId);
    if ([...this.fragmentIds(config), ...this.sidecarIds(config)].includes(fragmentId))
      config.overlay.exclude.push(fragmentId);
    this.#commit(config);
    return this.fragmentIds(config); // the instance's data is kept (ADR fragment-lifecycle)
  }

  /** A write of the owner's profile (a user mount, a setting, the vault): only under the
   * owner's own token, `caller` (#185, #187). Throws a 401 or 403. */
  #profileWrite(caller: string | undefined) {
    authorizeProfileWrite(caller, this.#env.AUTH_PUBLIC_KEY, this.config.owner, {
      revoked: this.config.revoked,
    });
  }

  async addProject(declaration: string | ProjectDeclaration, caller?: string) {
    await this.#ready();
    const name = nameOf(declaration);
    if (isUserMount(declaration)) {
      this.#profileWrite(caller);
      const mounts = await this.#readMounts();
      if (!mounts.some((m) => m.name === name)) await this.#writeMounts([...mounts, declaration]);
    } else {
      const config = this.config;
      if (!config.projects.some((p) => nameOf(p) === name)) {
        config.projects.push(declaration);
        this.kv.put("config", config);
      }
    }
    this.#ws.addProject(declaration);
    return this.#projects();
  }

  async updateProject(
    name: string,
    patch: { title?: string; mountPoint?: string },
    caller?: string,
  ) {
    await this.#ready();
    if (this.#userMounts().some((m) => m.name === name)) this.#profileWrite(caller);
    const project = this.#ws.updateProject(name, patch);
    if (this.#userMounts().some((m) => m.name === name)) {
      const mounts = await this.#readMounts();
      await this.#writeMounts(mounts.map((m) => (m.name === name ? project.options : m)));
    } else {
      const config = this.config;
      config.projects = config.projects.map((p) => (nameOf(p) === name ? project.options : p));
      this.kv.put("config", config);
    }
    return this.#projects();
  }

  async removeProject(name: string, caller?: string) {
    await this.#ready();
    if (this.#userMounts().some((m) => m.name === name)) {
      this.#profileWrite(caller);
      const mounts = await this.#readMounts();
      await this.#writeMounts(mounts.filter((m) => m.name !== name));
    } else {
      const config = this.config;
      config.projects = config.projects.filter((p) => nameOf(p) !== name);
      this.kv.put("config", config);
    }
    this.#ws.removeProject(name);
    return this.#projects();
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
  ): string {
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
      const user = authorize(token, this.#env.AUTH_PUBLIC_KEY, {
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
      this.#log({ ...line, user, decision: "allow" });
      return user;
    } catch (e) {
      const user = (e as AuthError).user;
      this.#log({
        ...line,
        ...(user ? { user } : {}),
        decision: "deny",
        reason: (e as Error).message,
      });
      throw e;
    }
  }

  #log(line: AuditLine) {
    this.#audit.push(line);
    if (this.#audit.length > 500) this.#audit.shift();
  }

  /** The public API's one entry (src/hosts/edge.ts): authorizes `method` for the token's user,
   * then runs it. A refusal is a reply, not an error: it keeps its status over RPC. */
  async entry(
    token: string,
    name: string,
    method: string,
    args: unknown[],
    peer?: string,
  ): Promise<EntryReply> {
    try {
      if (method === "create") {
        const options = args[0] as CreateOptions;
        if (options?.id !== name) throw new Error(`create: the id is "${name}"`);
        this.#authorize(token, name, "create", "admin", { owner: options.owner, peer });
      } else if (method === "run" || method === "tool") {
        const command =
          method === "tool"
            ? this.#tool(String(args[0]))
            : this.kv.get("config")
              ? this.#ws.registry.command(String(args[0]))
              : undefined;
        if (method === "tool" && !command)
          return { status: 404, error: `Unknown tool "${String(args[0])}"` };
        const id = command?.id ?? String(args[0]);
        this.#authorize(token, name, "run", command?.access ?? "write", {
          command: { id, access: command?.access ?? "write", expose: command?.expose ?? [] },
          peer,
        });
      } else {
        const needs = NEEDS[method];
        if (!needs) throw new Error(`No method "${method}" on a runtime's API`);
        const resource = method.endsWith("Content") ? String(args[0]) : undefined;
        this.#authorize(token, name, OPERATION[method] ?? method, needs, { resource, peer });
      }
      const fn = (this as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
      // a command acts for its caller: the token goes with the call, on the server only, to the
      // operations that authorize it themselves (a profile write)
      const callArgs = method === "run" || method === "tool" ? [args[0], args[1], token] : args;
      return { value: await fn.apply(this, callArgs) };
    } catch (e) {
      // a refusal from inside the call (a protected operation) keeps its status too
      if (e instanceof AuthError) return { status: e.status, error: e.message };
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
  ): { user: string; readOnly: boolean; token: string } | { status: 401 | 403; error: string } {
    try {
      const user = this.#authorize(
        token,
        name,
        kind === "runtime" ? "view" : kind,
        kind === "storage" ? "admin" : "read",
      );
      const config = this.kv.get<RuntimeConfig>("config");
      const level = user === config?.owner ? "admin" : config?.access?.[user];
      return { user, readOnly: level === "read", token };
    } catch (e) {
      if (e instanceof AuthError) return { status: e.status, error: e.message };
      throw e;
    }
  }

  /** The caller's user and level here (`RuntimeApi.principal`). No caller is refused, never
   * taken for the owner: a view action whose connection id holds different tokens has none
   * (runtime-views.ts, `#callerOf`). */
  principal(caller?: string): Principal {
    const config = this.config;
    if (!caller) throw new AuthError(401, "No caller");
    const { user } = verifyToken(caller, this.#env.AUTH_PUBLIC_KEY);
    const level = user === config.owner ? "admin" : config.access?.[user];
    if (!level) throw new AuthError(403, `${user} is not a member of ${config.id}`, user);
    return { user, level };
  }

  /** Gives `user` a level on this runtime, or (null) takes it back. */
  share(user: string, level: Level | null) {
    const config = this.config;
    const access = { ...config.access };
    if (level) access[user] = level;
    else delete access[user];
    config.access = access;
    this.kv.put("config", config);
    if (!level) this.#recheckEvents();
    return access;
  }

  /** Revokes `token` (a grant, an agent's token) and every token narrowed from it. */
  revoke(token: string) {
    const config = this.config;
    config.revoked = [...(config.revoked ?? []), revocationId(token, this.#env.AUTH_PUBLIC_KEY)];
    this.kv.put("config", config);
    this.#recheckEvents();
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
    const target = this.#handle(uri).getById(adapter) as Record<string, unknown> | undefined;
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

  /** A resource's bytes and MIME type, for the content route (src/hosts/edge.ts); undefined when
   * it has none. */
  async readContent(uri: string) {
    await this.#ready();
    const resource = this.#ws.resource(uri);
    const bytes = await resource.require(Content).bytes();
    return bytes && { bytes, mime: resource.mime ?? "application/octet-stream" };
  }

  /** Writes a resource's bytes, from the content route. */
  async writeContent(uri: string, bytes: Uint8Array) {
    await this.#ready();
    await this.#ws.resource(uri).require(Content).write(bytes);
  }

  /** Runs a command a fragment contributed; its reply is JSON (A2UI messages for UI commands). */
  async run(command: string, args: unknown = {}, caller?: string) {
    await this.#ready();
    const c = this.#ws.registry.command(command);
    if (!c) throw new Error(`No command "${command}"`);
    return await c.run(args, caller);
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

  /** The MCP tools, each with its arguments' schema. */
  tools() {
    return this.#mcpCommands().map((c) => ({
      name: toolName(c.id),
      title: c.title,
      description: c.title ?? c.id,
      inputSchema: c.input ?? { type: "object" },
    }));
  }

  /** Runs a tool: the arguments are checked against its schema before `run`. */
  async tool(name: string, args: unknown = {}, caller?: string) {
    await this.#ready();
    const command = this.#tool(name);
    if (!command) throw new Error(`Unknown tool "${name}"`);
    const errors = command.input ? validate(command.input, args) : [];
    if (errors.length) throw new Error(`Invalid arguments: ${errors.join("; ")}`);
    return await command.run(args, caller);
  }

  /** The client halves of this runtime's fragments: what the page imports (scripts/build.ts). */
  clientModules() {
    return this.fragmentIds()
      .map((id) => this.#catalog.fragments.get(id))
      .flatMap((f) =>
        f?.client
          ? [{ id: f.id, module: `fragments/${f.id}.js`, components: f.client.components }]
          : [],
      );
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

  async describe() {
    await this.#ready();
    const config = this.config;
    return {
      ...config,
      projects: this.#projects(),
      fragments: this.fragmentIds(config),
      sidecars: this.sidecarIds(config),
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

  #runtimeAdapters(registry: Registry, config: RuntimeConfig): void {
    const kv = this.kv;
    const catalog = this.#catalog;
    const profile = () => this.#env.PROFILE.getByName(config.owner);
    const profileWrite = (caller: string | undefined) => this.#profileWrite(caller);
    const app = catalog.applications.get(config.application.id);

    // Settings, by precedence: project > workspace (this runtime) > user profile > application
    // > fragment default. Keys are "<fragment-id>/<key>". `resolve` tells where a value came from.
    const fragmentDefault = (key: string) => {
      const slash = key.indexOf("/");
      return catalog.fragments.get(key.slice(0, slash))?.settings?.[key.slice(slash + 1)];
    };
    const setUser = (key: string, value: unknown) =>
      profile().call("setSetting", [key, value]) as Promise<void>;
    const put = (kvKey: string, value: unknown) =>
      value == null ? kv.delete(kvKey) : kv.put(kvKey, value);
    const workspaceSettings: SettingsApi = {
      async resolve(key) {
        const own = kv.get(`settings/workspace/${key}`);
        if (own !== undefined) return { value: own, from: "workspace" };
        const fromProfile = await profile().call("getSetting", [key]);
        if (fromProfile !== undefined) return { value: fromProfile, from: "profile" };
        if (app?.settings?.[key] !== undefined)
          return { value: app.settings[key], from: "application" };
        return { value: fragmentDefault(key), from: "fragment" };
      },
      get: async (key) => (await workspaceSettings.resolve(key)).value,
      async set(key, value, scope = "workspace", options) {
        if (scope === "user") {
          // the owner's profile: only under the owner's own token (#185)
          profileWrite(options?.caller);
          return setUser(key, value);
        }
        if (scope !== "workspace") throw new Error(`No ${scope} here: set it on a project`);
        put(`settings/workspace/${key}`, value);
      },
      async inspect(key) {
        return {
          default: fragmentDefault(key),
          application: app?.settings?.[key],
          user: await profile().call("getSetting", [key]),
          workspace: kv.get(`settings/workspace/${key}`),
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
      level: "project",
      source: "runtime",
      create: (handle) => {
        const name = (handle as unknown as { name: string }).name;
        const settings: SettingsApi = {
          async resolve(key) {
            const own = kv.get(`settings/project/${name}/${key}`);
            return own !== undefined
              ? { value: own, from: "project" }
              : workspaceSettings.resolve(key);
          },
          get: async (key) => (await settings.resolve(key)).value,
          async set(key, value, scope = "project", options) {
            if (scope === "project") put(`settings/project/${name}/${key}`, value);
            else await workspaceSettings.set(key, value, scope, options);
          },
          async inspect(key) {
            return {
              ...(await workspaceSettings.inspect(key)),
              project: kv.get(`settings/project/${name}/${key}`),
            };
          },
        };
        return settings;
      },
    });

    // The view hub, for fragments: publish, reload, close.
    registry.add({
      id: Views.id,
      level: "workspace",
      source: "runtime",
      create: () => ({
        open: async (ref: ViewRef) => this.#hubNow().open(ref),
        reload: async (id: string) => this.#hubNow().reload(id),
        close: (id: string) => this.#hubNow().remove(id),
        list: async () => this.#hubNow().list(),
        get: async (id: string) => this.#hubNow().get(id),
        update: async (id: string, fields: Record<string, unknown>) =>
          this.#hubNow().update(id, fields),
        connections: () => this.#hubObject?.connections ?? 0,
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

    // The vault: the profile keeps it sealed; a page seals and unseals (@statewalker/core.runtime-storage's page-files.ts),
    // and a secret unsealed for this runtime stays in its memory.
    const secret = (key: string) => {
      let value = this.#secrets.get(key);
      if (!value) {
        value = (async () => {
          const header = (await profile().call("vaultHeader", [])) as VaultHeader | undefined;
          const sealed = (await profile().call("vaultGet", [key])) as Sealed | undefined;
          if (!header || !sealed) throw new Error(`No secret "${key}" in the vault`);
          const answer = await this.#pageFiles.vault({ op: "unseal", header, sealed });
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
        const answer = (await this.#pageFiles.vault({ op: "seal", header, value })) as Extract<
          VaultAnswer,
          { sealed: Sealed }
        >;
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
  }
}
