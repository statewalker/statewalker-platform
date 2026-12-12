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
// `contribute` (no stored contribution snapshots, no stand-ins); no versions resolution; one
// generic call surface for clients: call(uri, adapter, method, args), open(viewUri), run(command,
// args) and action(a2uiActionMessage).

import { Registry } from "./adapters.js";
import { filesBackends } from "./files-backends.js";
import { contribute } from "./fragment.js";
import { Workspace } from "./workspace.js";

export class RuntimeCell {
  #active;

  constructor(kv, env, catalog) {
    this.kv = kv;
    this.env = env;
    this.catalog = catalog;
    this.wakes = (kv.get("_wakes") ?? 0) + 1;
    kv.put("_wakes", this.wakes);
    this.links = {}; // fragment id -> calls to its instance since this wake
  }

  // ---- lifecycle --------------------------------------------------------------------------

  create({ id, owner, application, overlay = {}, projects = ["notes"] }) {
    if (this.kv.get("config")) throw new Error(`App runtime ${id} exists`);
    const app = this.catalog.applications.get(application);
    if (!app) throw new Error(`No application "${application}"`);
    const config = {
      id,
      owner,
      application: { id: app.id, version: app.version },
      overlay: { add: overlay.add ?? [], exclude: overlay.exclude ?? [] },
      projects,
    };
    this.kv.put("config", config);
    return config;
  }

  get config() {
    const config = this.kv.get("config");
    if (!config) throw new Error("App runtime not created");
    return config;
  }

  fragmentIds(config = this.config) {
    const app = this.catalog.applications.get(config.application.id);
    const ids = [...app.fragments, ...config.overlay.add].filter(
      (id) => !config.overlay.exclude.includes(id),
    );
    return [...new Set(ids)];
  }

  get #ws() {
    this.#active ??= this.#build();
    return this.#active.workspace;
  }

  #build() {
    const config = this.config;
    const registry = new Registry();
    const workspace = new Workspace({ id: config.id, registry, projects: config.projects });
    this.#runtimeAdapters(registry, config);
    const active = { registry, workspace };
    for (const id of this.fragmentIds(config)) this.#contribute(active, id);
    return active;
  }

  #contribute({ registry, workspace }, fragmentId) {
    const fragment = this.catalog.fragments.get(fragmentId);
    if (!fragment) throw new Error(`No fragment "${fragmentId}"`);
    const name = `${this.config.id}/${fragmentId}`;
    const link = (method, args) => {
      this.links[fragmentId] = (this.links[fragmentId] ?? 0) + 1;
      return this.env.FRAGMENT.getByName(name).call("invoke", [
        this.config.id,
        fragmentId,
        method,
        args,
      ]);
    };
    const runtime = {
      addProject: (declaration) => this.addProject(declaration),
      run: (command, args) => this.run(command, args),
      backends: () => filesBackends(),
    };
    contribute(registry, fragment, link, { workspace, runtime });
  }

  install(fragmentId) {
    const config = this.config;
    if (!this.catalog.fragments.has(fragmentId)) throw new Error(`No fragment "${fragmentId}"`);
    if (this.fragmentIds(config).includes(fragmentId)) return this.fragmentIds(config);
    config.overlay.exclude = config.overlay.exclude.filter((id) => id !== fragmentId);
    if (!this.fragmentIds(config).includes(fragmentId)) config.overlay.add.push(fragmentId);
    this.kv.put("config", config);
    if (this.#active) this.#contribute(this.#active, fragmentId);
    return this.fragmentIds(config);
  }

  remove(fragmentId) {
    const config = this.config;
    config.overlay.add = config.overlay.add.filter((id) => id !== fragmentId);
    if (this.fragmentIds(config).includes(fragmentId)) config.overlay.exclude.push(fragmentId);
    this.kv.put("config", config);
    this.#active?.registry.removeSource(fragmentId);
    return this.fragmentIds(config); // the instance's data is kept (ADR fragment-lifecycle)
  }

  addProject(declaration) {
    const config = this.config;
    const name = typeof declaration === "string" ? declaration : declaration.name;
    if (!config.projects.some((p) => (p.name ?? p) === name)) {
      config.projects.push(declaration);
      this.kv.put("config", config);
    }
    this.#ws.addProject(declaration);
    return config.projects;
  }

  // ---- the client surface: every argument and result is cloneable -------------------------

  async call(uri, adapter, method, args = []) {
    const target = this.#ws.resolve(uri).require(adapter);
    if (typeof target[method] !== "function")
      throw new Error(`"${adapter}" has no method "${method}"`);
    return await target[method](...args);
  }

  open(viewUri) {
    return this.#ws.resolve(viewUri).open();
  }

  /** Runs a command a fragment contributed; its reply is JSON (A2UI messages for UI commands). */
  async run(command, args = {}) {
    const c = this.#ws.registry.command(command);
    if (!c) throw new Error(`No command "${command}"`);
    return await c.run(args);
  }

  /** An A2UI 1.0 `action` message from a surface: the event name is a command, its context the args. */
  async action(message) {
    const { name, context } = message.action;
    const reply = await this.run(name, context);
    return Array.isArray(reply) ? reply : [];
  }

  commands() {
    return this.#ws.registry.commands();
  }

  /** The client halves of this runtime's fragments: what the page imports (built by run.mjs). */
  clientModules() {
    return this.fragmentIds()
      .map((id) => this.catalog.fragments.get(id))
      .filter((f) => f.client)
      .map((f) => ({ id: f.id, module: `fragments/${f.id}.js`, components: f.client.components }));
  }

  adapters(uri) {
    const handle = this.#ws.resolve(uri);
    return (handle.resource ?? handle).list();
  }

  setting(uri, key) {
    return this.#ws.resolve(uri).require("runtime/settings").resolve(key);
  }

  setSetting(uri, key, value) {
    return this.#ws.resolve(uri).require("runtime/settings").set(key, value);
  }

  describe() {
    const config = this.config;
    return {
      ...config,
      fragments: this.fragmentIds(config),
      backends: filesBackends(),
      wakes: this.wakes,
      links: this.links,
    };
  }

  // ---- what every app runtime provides (platform.md: "by default the Application Runtime
  // registers adapters, allowing to access the user's profile, settings, vault") -------------

  #runtimeAdapters(registry, config) {
    const { kv, env, catalog } = this;
    const profile = () => env.PROFILE.getByName(config.owner);
    const app = catalog.applications.get(config.application.id);

    // Settings, by precedence: project > workspace (this runtime) > user profile > application
    // > fragment default. Keys are "<fragment-id>/<key>". `resolve` tells where a value came from.
    const workspaceSettings = {
      async resolve(key) {
        const own = kv.get(`settings/workspace/${key}`);
        if (own !== undefined) return { value: own, from: "workspace" };
        const fromProfile = await profile().call("getSetting", [key]);
        if (fromProfile !== undefined) return { value: fromProfile, from: "profile" };
        if (app.settings?.[key] !== undefined)
          return { value: app.settings[key], from: "application" };
        const slash = key.indexOf("/");
        const fragment = catalog.fragments.get(key.slice(0, slash));
        return { value: fragment?.settings?.[key.slice(slash + 1)], from: "fragment" };
      },
      get: async (key) => (await workspaceSettings.resolve(key)).value,
      set: (key, value) => kv.put(`settings/workspace/${key}`, value),
    };
    registry.add({
      id: "runtime/settings",
      level: "workspace",
      source: "runtime",
      create: () => workspaceSettings,
    });
    registry.add({
      id: "runtime/settings",
      level: "project",
      source: "runtime",
      create: (project) => {
        const settings = {
          async resolve(key) {
            const own = kv.get(`settings/project/${project.name}/${key}`);
            return own !== undefined
              ? { value: own, from: "project" }
              : workspaceSettings.resolve(key);
          },
          get: async (key) => (await settings.resolve(key)).value,
          set: (key, value) => kv.put(`settings/project/${project.name}/${key}`, value),
        };
        return settings;
      },
    });

    // The vault: the runtime only ever sees sealed values; unlocking happens in the client.
    registry.add({
      id: "runtime/vault",
      level: "workspace",
      source: "runtime",
      create: () => ({
        keys: () => profile().call("vaultKeys", []),
        sealed: (key) => profile().call("vaultGet", [key]),
      }),
    });
  }
}
