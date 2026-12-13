// PROTOTYPE: the app runtime: one per <user>/<name>, defines one workspace.
//
// Stored state (its "runtime configuration"), plain JSON in its kv:
//   config = { id, owner, application: { id, version }, overlay: { add: [], exclude: [] },
//              projects: [{ name, files?: { backend, root | handle } }] }   ("notes" = { name: "notes" })
//   settings/workspace/<fragment>/<key>, settings/project/<name>/<fragment>/<key>
// Active state (rebuilt on every wake, dropped on sleep): a Registry and a Workspace.
//
// Sources: kernel.core AppRuntime + runtime configuration (application ref + overlay, resolved
// versions, schema, migrations, stand-ins): packages/kernel.core/src/{app-runtime-object,
// runtime-configuration,app-runtime}.ts; settings precedence: kernel.core runtime-settings.ts and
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

import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import type { Adaptable } from "../model/adaptable.ts";
import type { Catalog } from "../model/catalog.ts";
import { checkRequires, contribute } from "../model/fragment.ts";
import { Registry } from "../model/registry.ts";
import {
  PageFiles,
  type RuntimeApi,
  Settings,
  type SettingsApi,
  Vault,
  Views,
} from "../model/runtime-api.ts";
import { type ProjectDeclaration, ResourceView, Workspace } from "../model/workspace.ts";
import type { FilesSpec } from "../storage/files-backends.ts";
import { filesBackends } from "../storage/files-backends.ts";
import { type Kv, sqlKv } from "../storage/kv.ts";
import { type FramePort, PageFilesHub } from "../storage/page-files.ts";
import { type Port, RuntimeViews, type ViewRef } from "../views/runtime-views.ts";
import type { Env } from "./env.ts";

type ViewSnapshot = ReturnType<RuntimeViews["snapshot"]>;

export interface RuntimeConfig {
  id: string;
  owner: string;
  application: { id: string; version: string };
  overlay: { add: string[]; exclude: string[] };
  projects: (string | ProjectDeclaration)[];
}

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

/** A project declaration as clients see it: an S3 storage's secret key left out. */
const withoutSecrets = (p: string | ProjectDeclaration) => {
  const files = typeof p === "string" ? undefined : (p.files as { s3?: object } | undefined);
  return files?.s3 && typeof p !== "string"
    ? { ...p, files: { ...files, s3: { ...files.s3, secretAccessKey: undefined } } }
    : p;
};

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
  #runtime: RuntimeApi = {
    addProject: (declaration) => this.addProject(declaration),
    removeProject: (name) => this.removeProject(name),
    updateProject: (name, patch) => this.updateProject(name, patch),
    run: async (command, args) => (await this.run(command.id, args)) as never,
    backends: filesBackends,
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
    const workspace = new Workspace({ id: config.id, registry, projects: config.projects });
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
      if (this.#active?.workspace === workspace)
        void this.#hub?.then((hub) => hub.resourceChanged(uri));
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
      this.#ws; // assemble before the first load
      await hub.restore(this.kv.get<ViewSnapshot>("views") ?? []);
      const save = () => this.kv.put("views", hub.snapshot());
      save();
      // Refs and subscriber fields: saved when an object comes or goes, or a field changes.
      hub.hub.subscribe(() => save());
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
  serve(port: Port): () => void {
    const queued: { data: unknown }[] = [];
    let deliver: ((e: { data: unknown }) => void) | undefined;
    port.addEventListener("message", (e) => (deliver ? deliver(e) : queued.push(e)));
    port.start?.();
    let stop: (() => void) | undefined;
    let stopped = false;
    void this.#views().then((hub) => {
      if (stopped) return;
      stop = hub.serve({
        postMessage: (data) => port.postMessage(data),
        addEventListener: (_: "message", listener: (e: { data: unknown }) => void) => {
          deliver = listener;
          for (const e of queued.splice(0)) listener(e);
        },
        removeEventListener: () => {
          deliver = undefined;
        },
      });
    });
    return () => {
      stopped = true;
      stop?.();
    };
  }

  /** The storages pages hold, served over their storage connections. */
  #pageFiles = new PageFilesHub();

  /** Serves one page's storage connection (src/storage/page-files.ts); returns what stops it. */
  serveStorage(port: FramePort): () => void {
    return this.#pageFiles.serve(port);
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

  addProject(declaration: string | ProjectDeclaration) {
    const config = this.config;
    const name = typeof declaration === "string" ? declaration : declaration.name;
    if (!config.projects.some((p) => (typeof p === "string" ? p : p.name) === name)) {
      config.projects.push(declaration);
      this.kv.put("config", config);
    }
    this.#ws.addProject(declaration);
    return config.projects;
  }

  updateProject(name: string, patch: { title?: string; mountPoint?: string }) {
    const project = this.#ws.updateProject(name, patch);
    const config = this.config;
    config.projects = config.projects.map((p) =>
      (typeof p === "string" ? p : p.name) === name ? project.options : p,
    );
    this.kv.put("config", config);
    return config.projects;
  }

  removeProject(name: string) {
    const config = this.config;
    config.projects = config.projects.filter((p) => (typeof p === "string" ? p : p.name) !== name);
    this.kv.put("config", config);
    this.#ws.removeProject(name);
    return config.projects;
  }

  // ---- the client surface: every argument and result is cloneable -------------------------

  #handle(uri: string): Adaptable {
    const handle = this.#ws.resolve(uri);
    if (handle instanceof ResourceView) throw new Error(`A view URI has no adapters: ${uri}`);
    return handle;
  }

  async call(uri: string, adapter: string, method: string, args: unknown[] = []) {
    const target = this.#handle(uri).getById(adapter) as Record<string, unknown> | undefined;
    if (!target) throw new Error(`No adapter "${adapter}" on ${uri}`);
    const fn = target[method];
    if (typeof fn !== "function") throw new Error(`"${adapter}" has no method "${method}"`);
    return await fn.apply(target, args);
  }

  open(viewUri: string) {
    const view = this.#ws.resolve(viewUri);
    if (!(view instanceof ResourceView)) throw new Error(`Not a view URI: ${viewUri}`);
    return view.open();
  }

  /** Runs a command a fragment contributed; its reply is JSON (A2UI messages for UI commands). */
  async run(command: string, args: unknown = {}) {
    const c = this.#ws.registry.command(command);
    if (!c) throw new Error(`No command "${command}"`);
    return await c.run(args);
  }

  commands() {
    return this.#ws.registry.commands();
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

  adapters(uri: string) {
    const handle = this.#ws.resolve(uri);
    return (handle instanceof ResourceView ? handle.resource : handle).list();
  }

  setting(uri: string, key: string) {
    return this.#handle(uri).require(Settings).resolve(key);
  }

  setSetting(uri: string, key: string, value: unknown) {
    return this.#handle(uri).require(Settings).set(key, value);
  }

  describe() {
    const config = this.config;
    return {
      ...config,
      projects: config.projects.map(withoutSecrets),
      fragments: this.fragmentIds(config),
      sidecars: this.sidecarIds(config),
      backends: filesBackends(),
      wakes: this.wakes,
      links: this.links,
    };
  }

  // ---- what every app runtime provides (platform.md: "by default the Application Runtime
  // registers adapters, allowing to access the user's profile, settings, vault") -------------

  #runtimeAdapters(registry: Registry, config: RuntimeConfig): void {
    const kv = this.kv;
    const catalog = this.#catalog;
    const profile = () => this.#env.PROFILE.getByName(config.owner);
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
      async set(key, value, scope = "workspace") {
        if (scope === "user") return setUser(key, value);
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
          async set(key, value, scope = "project") {
            if (scope === "project") put(`settings/project/${name}/${key}`, value);
            else await workspaceSettings.set(key, value, scope);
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

    // The vault: the runtime only ever sees sealed values; unlocking happens in the client.
    registry.add({
      id: Vault.id,
      level: "workspace",
      source: "runtime",
      create: () => ({
        keys: async () => (await profile().call("vaultKeys", [])) as string[],
        sealed: (key: string) => profile().call("vaultGet", [key]),
      }),
    });
  }
}
