import type { FilesApi } from "@statewalker/webrun-files";
import {
  type AdapterCtor,
  type AdapterLevel,
  adapterIdOf,
  type Project,
  Workspace,
} from "@statewalker/workspace.core";
import {
  type ContributionSnapshot,
  loadRuntimeConfiguration,
  type ResolvedFragment,
  type RuntimeConfiguration,
  type RuntimeStorage,
  saveRuntimeConfiguration,
} from "./runtime-configuration.js";
import { readSetting } from "./runtime-settings.js";

/** What a fragment's `init` may return: a cleanup, run when the fragment is deactivated. */
export type Cleanup = () => void | Promise<void>;

/** A fragment's in-process module: `init(ctx)` registers its contributions through its context. */
export interface FragmentModule {
  // biome-ignore lint/suspicious/noConfusingVoidType: an init may return nothing
  init(ctx: FragmentContext): void | Cleanup | Promise<void | Cleanup>;
}

/** A link the host made to one fragment instance; it carries cloneable values only. */
export interface InstanceLink {
  call(method: string, args: readonly unknown[]): Promise<unknown>;
}

/** What the host gives an app runtime: fragment code, links to instances, the user's profile. */
export interface AppRuntimeHost {
  /** The in-process module of a fragment at the version the runtime configuration resolved. */
  loadModule(id: string, version: string): FragmentModule | Promise<FragmentModule>;
  /**
   * A new link to the fragment instance `name` (`<app runtime>/<fragment id>`). The app runtime
   * asks for one on an instance's first call, and again after any error on it; it never stores
   * a link.
   */
  connect(name: string): InstanceLink | Promise<InstanceLink>;
  /** The user's profile settings, keyed `<fragment-id>/<key>`. */
  readonly profile?: { getSetting(key: string): unknown | Promise<unknown> };
  /**
   * Every event a fragment emits (`ctx.events.emit`), for the clients attached from outside the
   * process (a host pushes it over their WebSockets). Called after the in-process listeners;
   * the payload must be cloneable. It outlives sleep: the host gives it once.
   */
  publish?(type: string, payload: unknown): void;
}

/** How to run an app runtime. */
export interface AppRuntimeOptions {
  /** Its id, `<user>/<name>`. */
  readonly id: string;
  /** Its storage, holding the runtime configuration. */
  readonly storage: RuntimeStorage;
  /** Its files: what the authoritative Workspace is built over. */
  readonly files: FilesApi;
  readonly host: AppRuntimeHost;
}

/** An extension a fragment's snapshot contributes to a point. */
export interface RuntimeExtension {
  /** The fragment contributing it. */
  readonly contributor: string;
  readonly point: string;
  readonly [field: string]: unknown;
}

/** A command handler; its input and result are the caller's. */
export type CommandHandler = (input: unknown) => unknown;

/** Where to read a setting. */
export interface SettingOptions {
  /** The project whose `.project/settings.json` is read first: its name or the project. */
  readonly project?: string | Project;
}

/**
 * What a fragment's `init` receives: the app runtime narrowed to one fragment. Every
 * registration made through it is recorded and undone when the fragment is deactivated.
 */
export interface FragmentContext {
  readonly fragment: { readonly id: string; readonly version: string };
  /** The app runtime's id, `<user>/<name>`. */
  readonly appRuntime: string;
  /** The authoritative Workspace. */
  readonly workspace: Workspace;
  readonly adapters: {
    /** Register an adapter factory at a level; returns its removal. */
    register<T>(
      level: AdapterLevel,
      token: AdapterCtor<T>,
      // biome-ignore lint/suspicious/noExplicitAny: the host is the level's handle type
      factory: (host: any) => T | null,
    ): () => void;
  };
  readonly commands: {
    /** Register a command handler; returns its removal. */
    register(id: string, handler: CommandHandler): () => void;
    /** Call any command of the app runtime, activating its fragment when needed. */
    call(id: string, input?: unknown): Promise<unknown>;
  };
  /** The extensions every fragment contributes to `point`. */
  extensions(point: string): readonly RuntimeExtension[];
  readonly events: {
    on(type: string, listener: (payload: unknown) => void): () => void;
    emit(type: string, payload?: unknown): void;
  };
  readonly settings: {
    /** One of the fragment's settings (`<key>`, without the fragment's id), by precedence. */
    get<T = unknown>(key: string, options?: SettingOptions): Promise<T | undefined>;
  };
  /** The app runtime's locale. */
  readonly l10n: { readonly locale?: string; readonly fallback?: string };
  /** Call a method of the fragment's own instance; arguments and result must be cloneable. */
  call<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
}

/** One fragment as a client sees it at attach. */
export interface AttachedFragment {
  readonly id: string;
  readonly version: string;
  readonly snapshot: ContributionSnapshot;
}

/** A client attached to an app runtime (no identity yet). */
export interface RuntimeSession {
  readonly id: string;
  /** The manifests' snapshot: what a client builds its own Workspace from. */
  readonly fragments: readonly AttachedFragment[];
  /** The authoritative Workspace, for a client in the same process. */
  readonly workspace: Workspace;
  call(command: string, input?: unknown): Promise<unknown>;
  on(type: string, listener: (payload: unknown) => void): () => void;
}

/**
 * A contribution the stored snapshot names but the fragment's code no longer makes (an upgrade
 * removed it). The stand-in that failed unregisters itself, and the snapshot drops it.
 */
export class ContributionRemoved extends Error {
  override readonly name = "ContributionRemoved";
  constructor(
    readonly fragment: string,
    /** The command's id or the adapter token's id. */
    readonly contribution: string,
  ) {
    super(`The fragment "${fragment}" no longer contributes "${contribution}"`);
  }
}

interface CommandEntry {
  readonly fragment: string;
  readonly handler?: CommandHandler;
}

interface Activation {
  readonly undo: Cleanup[];
  cleanup?: Cleanup;
}

/** The in-memory state of an awake app runtime: dropped on sleep. */
interface Active {
  config: RuntimeConfiguration;
  readonly workspace: Workspace;
  readonly commands: Map<string, CommandEntry>;
  readonly listeners: Map<string, Set<(payload: unknown) => void>>;
  readonly standIns: Map<string, (() => void)[]>;
  readonly activations: Map<string, Promise<Activation>>;
  readonly links: Map<string, Promise<InstanceLink>>;
  /** Fragments being deactivated: an activation waits for it to finish. */
  readonly deactivating: Map<string, Promise<void>>;
}

interface AdapterEntry {
  readonly token: string;
  readonly level: AdapterLevel;
  readonly when?: { readonly name?: string };
}

const LEVELS: readonly string[] = ["workspace", "project", "resource"];

/**
 * An app runtime: the object that defines one workspace and runs the fragments it uses. It wakes
 * on its first request: it loads its runtime configuration, builds the authoritative Workspace,
 * registers lazy stand-ins from the fragments' contribution snapshots, and activates only the
 * fragments that opted in to eager activation. A lazy fragment's `init(ctx)` runs when one of its
 * contributions is first used. `sleep` drops everything in memory; the storage stays.
 *
 * It uses only what every runtime offers (no Node built-ins, no DOM), so each host can run it
 * inside its Durable Object; a test runs it in process over in-memory storage.
 */
export class AppRuntime {
  #active: Promise<Active> | undefined;

  constructor(private readonly options: AppRuntimeOptions) {}

  get id(): string {
    return this.options.id;
  }

  /** Whether the app runtime is awake: woken, and not put to sleep since. */
  get awake(): boolean {
    return this.#active !== undefined;
  }

  /** Attach a client (no identity yet), waking the app runtime when needed. */
  async attach(): Promise<RuntimeSession> {
    const active = await this.#wake();
    return {
      id: this.id,
      fragments: active.config.resolved.fragments.map(({ id, version, snapshot }) => ({
        id,
        version,
        snapshot: structuredClone(snapshot),
      })),
      workspace: active.workspace,
      call: (command, input) => this.call(command, input),
      on: (type, listener) => this.#on(active, type, listener),
    };
  }

  /** Call a command, waking the app runtime and activating the command's fragment as needed. */
  async call(command: string, input?: unknown): Promise<unknown> {
    return this.#callCommand(await this.#wake(), command, input);
  }

  /**
   * Deactivate a fragment: run its cleanup and undo every registration it made. Its declared
   * contributions are stand-ins again, so a later use activates it anew.
   */
  async deactivate(fragmentId: string): Promise<void> {
    if (!this.#active) return;
    const active = await this.#active;
    const pending = active.activations.get(fragmentId);
    if (!pending) return;
    active.activations.delete(fragmentId);
    // A use arriving meanwhile waits for this to finish (#activate), then activates anew.
    const deactivating = (async () => {
      const activation = await pending.catch(() => undefined);
      if (!activation) return;
      try {
        await undo(activation);
      } finally {
        this.#registerStandIns(active, fragmentId);
      }
    })();
    active.deactivating.set(fragmentId, deactivating);
    try {
      await deactivating;
    } finally {
      if (active.deactivating.get(fragmentId) === deactivating) {
        active.deactivating.delete(fragmentId);
      }
    }
  }

  /** The runtime evicted the app runtime: everything in memory goes, the storage stays. */
  sleep(): void {
    this.#active = undefined;
  }

  #wake(): Promise<Active> {
    if (!this.#active) {
      const waking = this.#build();
      this.#active = waking;
      waking.catch(() => {
        if (this.#active === waking) this.#active = undefined;
      });
    }
    return this.#active;
  }

  async #build(): Promise<Active> {
    const config = await loadRuntimeConfiguration(this.options.storage);
    if (!config) throw new Error(`The app runtime "${this.id}" was never created`);
    const workspace = new Workspace().setFileSystem(this.options.files, this.id);
    await workspace.open();
    const active: Active = {
      config,
      workspace,
      commands: new Map(),
      listeners: new Map(),
      standIns: new Map(),
      activations: new Map(),
      links: new Map(),
      deactivating: new Map(),
    };
    for (const fragment of config.resolved.fragments) this.#registerStandIns(active, fragment.id);
    for (const fragment of config.resolved.fragments) {
      if (fragment.activation === "eager") await this.#activate(active, fragment.id);
    }
    return active;
  }

  // ── Stand-ins ────────────────────────────────────────────────────────────────────────────────

  /** Register a fragment's stand-ins from its snapshot, replacing those it had. */
  #registerStandIns(active: Active, fragmentId: string): void {
    for (const off of active.standIns.get(fragmentId) ?? []) off();
    const fragment = fragmentOf(active, fragmentId);
    if (!fragment) return;
    const offs: (() => void)[] = [];
    for (const id of commandIds(fragment.snapshot)) {
      const existing = active.commands.get(id);
      if (existing?.handler) continue; // a live handler keeps its place
      const entry: CommandEntry = { fragment: fragmentId };
      active.commands.set(id, entry);
      offs.push(() => {
        if (active.commands.get(id) === entry) active.commands.delete(id);
      });
    }
    for (const adapter of adapterEntries(fragment.snapshot)) {
      offs.push(this.#registerAdapterStandIn(active, fragmentId, adapter));
    }
    active.standIns.set(fragmentId, offs);
  }

  #registerAdapterStandIn(active: Active, fragmentId: string, adapter: AdapterEntry): () => void {
    const registry = active.workspace.adaptersRegistry;
    const { token, level } = adapter;
    const standIn = (host: object): object | null =>
      matches(adapter, host) ? this.#proxy(active, fragmentId, adapter, standIn, off, host) : null;
    const off: () => void = registry.register(level, token, standIn);
    return off;
  }

  /**
   * The stand-in adapter handed out before the fragment runs: every method is async; the first
   * call activates the fragment, then calls the real adapter built for the same host.
   */
  #proxy(
    active: Active,
    fragmentId: string,
    adapter: AdapterEntry,
    standIn: (host: object) => unknown,
    unregister: () => void,
    host: object,
  ): object {
    const registry = active.workspace.adaptersRegistry;
    let built: { impl: unknown; adapter: unknown } | undefined;
    const real = async () => {
      await this.#activate(active, fragmentId);
      const impl = registry.getFactory(adapter.level, adapter.token);
      if (!impl || impl === standIn) {
        unregister(); // the stand-in unregisters itself
        throw new ContributionRemoved(fragmentId, adapter.token);
      }
      if (built?.impl !== impl) built = { impl, adapter: instantiate(impl, host) };
      if (built.adapter === null || built.adapter === undefined) {
        throw new Error(`The adapter "${adapter.token}" does not apply to ${String(host)}`);
      }
      return built.adapter as Record<PropertyKey, unknown>;
    };
    const methods = new Map<string, (...args: unknown[]) => Promise<unknown>>();
    return new Proxy(
      {},
      {
        get(_target, prop) {
          // Not a thenable, not a primitive: only named members are forwarded.
          if (typeof prop !== "string" || prop === "then" || prop === "toJSON") return undefined;
          let method = methods.get(prop);
          if (!method) {
            method = async (...args: unknown[]) => {
              const target = await real();
              const member = target[prop];
              return typeof member === "function" ? member.apply(target, args) : member;
            };
            methods.set(prop, method);
          }
          return method;
        },
      },
    );
  }

  // ── Activation ───────────────────────────────────────────────────────────────────────────────

  #activate(active: Active, fragmentId: string): Promise<Activation> {
    let pending = active.activations.get(fragmentId);
    if (!pending) {
      const deactivating = active.deactivating.get(fragmentId);
      pending = deactivating
        ? deactivating.catch(() => undefined).then(() => this.#runInit(active, fragmentId))
        : this.#runInit(active, fragmentId);
      active.activations.set(fragmentId, pending);
      const started = pending;
      started.catch(() => {
        if (active.activations.get(fragmentId) === started) active.activations.delete(fragmentId);
      });
    }
    return pending;
  }

  async #runInit(active: Active, fragmentId: string): Promise<Activation> {
    const fragment = fragmentOf(active, fragmentId);
    if (!fragment) throw new Error(`The fragment "${fragmentId}" is not in "${this.id}"`);
    const module = await this.options.host.loadModule(fragment.id, fragment.version);
    const activation: Activation = { undo: [] };
    const registered = { commands: new Set<string>(), adapters: new Set<string>() };
    const ctx = this.#context(active, fragment, activation, registered);
    try {
      const cleanup = await module.init(ctx);
      if (typeof cleanup === "function") activation.cleanup = cleanup;
    } catch (error) {
      await undo(activation);
      this.#registerStandIns(active, fragmentId);
      throw error;
    }
    await this.#refreshSnapshot(active, fragmentId, registered);
    return activation;
  }

  /** Drop from the stored snapshot what the fragment's code did not register. */
  async #refreshSnapshot(
    active: Active,
    fragmentId: string,
    registered: { commands: Set<string>; adapters: Set<string> },
  ): Promise<void> {
    const fragment = fragmentOf(active, fragmentId);
    if (!fragment) return;
    const { snapshot } = fragment;
    const commands = snapshot.commands.filter((c) => {
      const id = commandIdOf(c);
      return id === undefined || registered.commands.has(id);
    });
    const adapters = snapshot.adapters.filter((a) => {
      const entry = adapterEntryOf(a);
      return entry === undefined || registered.adapters.has(`${entry.level}|${entry.token}`);
    });
    if (
      commands.length === snapshot.commands.length &&
      adapters.length === snapshot.adapters.length
    ) {
      return;
    }
    const config = active.config;
    const next: RuntimeConfiguration = {
      ...config,
      resolved: {
        ...config.resolved,
        fragments: config.resolved.fragments.map((f) =>
          f.id === fragmentId ? { ...f, snapshot: { ...snapshot, commands, adapters } } : f,
        ),
      },
    };
    await saveRuntimeConfiguration(this.options.storage, next);
    active.config = next;
  }

  #context(
    active: Active,
    fragment: ResolvedFragment,
    activation: Activation,
    registered: { commands: Set<string>; adapters: Set<string> },
  ): FragmentContext {
    const fragmentId = fragment.id;
    const record = (off: () => void) => {
      let done = false;
      const once = () => {
        if (done) return;
        done = true;
        off();
      };
      activation.undo.push(once);
      return once;
    };
    const instanceName = `${this.id}/${fragmentId}`;
    return {
      fragment: { id: fragmentId, version: fragment.version },
      appRuntime: this.id,
      workspace: active.workspace,
      adapters: {
        register: (level, token, factory) => {
          const id = adapterIdOf(token);
          if (id !== undefined) registered.adapters.add(`${level}|${id}`);
          return record(active.workspace.adaptersRegistry.register(level, token, factory));
        },
      },
      commands: {
        register: (id, handler) => {
          const existing = active.commands.get(id);
          if (existing?.handler || (existing && existing.fragment !== fragmentId)) {
            throw new Error(`The command "${id}" is already registered by "${existing.fragment}"`);
          }
          const entry: CommandEntry = { fragment: fragmentId, handler };
          active.commands.set(id, entry);
          registered.commands.add(id);
          return record(() => {
            if (active.commands.get(id) === entry) active.commands.delete(id);
          });
        },
        call: (id, input) => this.#callCommand(active, id, input),
      },
      extensions: (point) =>
        active.config.resolved.fragments.flatMap((f) =>
          f.snapshot.extensions
            .filter((e): e is Record<string, unknown> => isObject(e) && e.point === point)
            .map((e) => ({ ...structuredClone(e), contributor: f.id, point })),
        ),
      events: {
        on: (type, listener) => record(this.#on(active, type, listener)),
        emit: (type, payload) => this.#emit(active, type, payload),
      },
      settings: {
        get: async <T>(key: string, options: SettingOptions = {}) =>
          (await readSetting({
            config: active.config,
            workspace: active.workspace,
            fragment: fragmentOf(active, fragmentId) ?? fragment,
            key,
            ...(options.project === undefined ? {} : { project: options.project }),
            ...(this.options.host.profile ? { profile: this.options.host.profile } : {}),
          })) as T | undefined,
      },
      l10n: Object.freeze({ ...(active.config.overlay.l10n ?? {}) }),
      call: async <T>(method: string, ...args: unknown[]) => {
        if (fragment.placement !== "instance") {
          throw new Error(`The fragment "${fragmentId}" has no fragment instance`);
        }
        return (await this.#callInstance(active, instanceName, method, args)) as T;
      },
    };
  }

  // ── Commands, events, links ──────────────────────────────────────────────────────────────────

  async #callCommand(active: Active, id: string, input: unknown): Promise<unknown> {
    const entry = active.commands.get(id);
    if (!entry) throw new Error(`No command "${id}" in "${this.id}"`);
    if (entry.handler) return entry.handler(input);
    await this.#activate(active, entry.fragment);
    const now = active.commands.get(id);
    if (now?.handler) return now.handler(input);
    if (now === entry) active.commands.delete(id); // the stand-in unregisters itself
    throw new ContributionRemoved(entry.fragment, id);
  }

  #emit(active: Active, type: string, payload: unknown): void {
    emit(active, type, payload);
    try {
      this.options.host.publish?.(type, payload);
    } catch (error) {
      console.error(`[app-runtime] publishing a "${type}" event failed:`, error);
    }
  }

  #on(active: Active, type: string, listener: (payload: unknown) => void): () => void {
    const set = active.listeners.get(type) ?? new Set<(payload: unknown) => void>();
    active.listeners.set(type, set);
    const own = (payload: unknown) => listener(payload);
    set.add(own);
    return () => {
      active.listeners.get(type)?.delete(own);
    };
  }

  /** Call an instance through the host's link: made on first call, dropped after any error. */
  async #callInstance(
    active: Active,
    name: string,
    method: string,
    args: unknown[],
  ): Promise<unknown> {
    let link = active.links.get(name);
    if (!link) {
      link = Promise.resolve().then(() => this.options.host.connect(name));
      active.links.set(name, link);
    }
    try {
      return await (await link).call(method, args);
    } catch (error) {
      if (active.links.get(name) === link) active.links.delete(name);
      throw error;
    }
  }
}

async function undo(activation: Activation): Promise<void> {
  const cleanup = activation.cleanup;
  activation.cleanup = undefined;
  try {
    await cleanup?.();
  } finally {
    for (const off of activation.undo.splice(0).reverse()) off();
  }
}

function emit(active: Active, type: string, payload: unknown): void {
  for (const listener of [...(active.listeners.get(type) ?? [])]) {
    try {
      listener(payload);
    } catch (error) {
      console.error(`[app-runtime] a "${type}" listener threw:`, error);
    }
  }
}

function fragmentOf(active: Active, id: string): ResolvedFragment | undefined {
  return active.config.resolved.fragments.find((f) => f.id === id);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function commandIdOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  return isObject(value) && typeof value.id === "string" ? value.id : undefined;
}

function commandIds(snapshot: ContributionSnapshot): string[] {
  return snapshot.commands.map(commandIdOf).filter((id): id is string => id !== undefined);
}

function adapterEntryOf(value: unknown): AdapterEntry | undefined {
  if (!isObject(value) || typeof value.token !== "string") return undefined;
  if (typeof value.level !== "string" || !LEVELS.includes(value.level)) return undefined;
  return {
    token: value.token,
    level: value.level as AdapterLevel,
    ...(isObject(value.when) ? { when: value.when as AdapterEntry["when"] } : {}),
  };
}

function adapterEntries(snapshot: ContributionSnapshot): AdapterEntry[] {
  return snapshot.adapters.map(adapterEntryOf).filter((a): a is AdapterEntry => a !== undefined);
}

/** Whether a stand-in's condition holds for a handle: `when.name` is a glob on its name. */
function matches(adapter: AdapterEntry, host: object): boolean {
  const pattern = adapter.when?.name;
  if (pattern === undefined) return true;
  const h = host as { path?: unknown; projectName?: unknown };
  const name =
    typeof h.projectName === "string"
      ? h.projectName
      : typeof h.path === "string"
        ? (h.path.split("/").pop() ?? "")
        : "";
  return globToRegExp(pattern).test(name);
}

function globToRegExp(glob: string): RegExp {
  const source = glob
    .split("")
    .map((c) => (c === "*" ? ".*" : c === "?" ? "." : c.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
    .join("");
  return new RegExp(`^${source}$`);
}

function instantiate(impl: unknown, host: object): unknown {
  const fn = impl as { prototype?: unknown } & ((host: object) => unknown);
  if (typeof fn !== "function") return undefined;
  if (typeof fn.prototype === "object" && fn.prototype !== null) {
    return new (fn as unknown as new (host: object) => unknown)(host);
  }
  return fn(host);
}
