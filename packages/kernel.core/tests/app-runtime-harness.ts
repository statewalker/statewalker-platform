// Seam 1 (statewalker-root#732): an app runtime in process, on in-memory storage. The harness
// plays the host: it holds the catalog, the fragments' in-process modules and their instances,
// the app runtime's storage and files (which survive sleep), and the user's profile. It creates
// an app runtime, attaches to it, and forces sleep (in-memory state dropped) and restarts (a new
// object over the same storage), as a runtime evicting a Durable Object would.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import {
  type CatalogFragment,
  createAppRuntime,
  createMemoryRuntimeStorage,
  type FeatureManifest,
  type RuntimeCatalog,
  type RuntimeOverlay,
  type RuntimeStorage,
  readFeatureManifest,
} from "../src/index.js";
import {
  AppRuntime,
  type AppRuntimeHost,
  type FragmentModule,
  type InstanceLink,
} from "../src/runtime.js";

const FEATURE_SCHEMA = "https://example.org/schemas/feature.v1.schema.json";
const FRAGMENT_SCHEMA = "https://example.org/schemas/fragment.v1.schema.json";

/** A feature as the host's catalog holds it. */
export function feature(manifest: Record<string, unknown>): FeatureManifest {
  return readFeatureManifest(
    JSON.stringify({ $schema: FEATURE_SCHEMA, version: "1.0.0", ...manifest }),
  );
}

/** A catalog fragment with its contribution snapshot. */
export function catalogFragment(
  id: string,
  options: {
    version?: string;
    requires?: Record<string, string>;
    instance?: boolean;
    activation?: "lazy" | "eager";
    commands?: unknown[];
    adapters?: unknown[];
    extensions?: unknown[];
  } = {},
): CatalogFragment {
  return {
    manifest: {
      $schema: FRAGMENT_SCHEMA,
      id,
      version: options.version ?? "1.0.0",
      engines: { platform: "^1.0.0" },
      ...(options.requires ? { requires: options.requires } : {}),
      aspects: options.instance ? { server: {}, client: {} } : { client: {} },
    },
    ...(options.activation ? { activation: options.activation } : {}),
    snapshot: {
      commands: options.commands ?? [],
      adapters: options.adapters ?? [],
      extensions: options.extensions ?? [],
    },
  };
}

/** A fragment instance's class: built over its own storage, which survives sleep. */
export type InstanceClass = new (storage: Map<string, unknown>) => object;

export interface HarnessOptions {
  readonly id?: string;
  readonly catalog: RuntimeCatalog;
  /** The in-process modules, by fragment id. */
  readonly modules: Readonly<Record<string, FragmentModule>>;
  /** The fragment instances' classes, by fragment id. */
  readonly instances?: Readonly<Record<string, InstanceClass>>;
  readonly application?: { readonly id: string; readonly range?: string };
  readonly overlay?: RuntimeOverlay;
  /** The user's profile settings, `<fragment-id>/<key>`. */
  readonly profile?: Readonly<Record<string, unknown>>;
  /** Files to put in the app runtime's storage at creation, by path. */
  readonly files?: Readonly<Record<string, string>>;
}

export interface Harness {
  /** The app runtime's storage, where its runtime configuration is kept. */
  readonly storage: RuntimeStorage;
  readonly files: MemFilesApi;
  /** The app runtime object the host holds now. */
  readonly runtime: AppRuntime;
  /** The links the host made to fragment instances, by instance name, in order. */
  readonly links: string[];
  /** The fragment instances the host created (a sleep evicts them), by instance name, in order. */
  readonly instancesCreated: string[];
  /** The events the app runtime handed to the host's `publish`, in order. */
  readonly published: { type: string; payload: unknown }[];
  /** Make every link made so far fail on its next call, as a broken connection would. */
  breakLinks(): void;
  /** The runtime evicts the app runtime and its instances: in-memory state goes, storage stays. */
  sleep(): void;
  /** The process restarts: a new app runtime object over the same storage. */
  restart(): void;
}

/** Create an app runtime in memory and the host around it. */
export async function createHarness(options: HarnessOptions): Promise<Harness> {
  const id = options.id ?? "john-smith/notes";
  const storage = createMemoryRuntimeStorage();
  const files = new MemFilesApi();
  for (const [path, text] of Object.entries(options.files ?? {})) {
    await files.write(path, [new TextEncoder().encode(text)]);
  }
  await createAppRuntime(storage, {
    id,
    catalog: options.catalog,
    ...(options.application ? { application: options.application } : {}),
    ...(options.overlay ? { overlay: options.overlay } : {}),
  });

  const instanceStorage = new Map<string, Map<string, unknown>>();
  let live = new Map<string, object>();
  const links: string[] = [];
  const instancesCreated: string[] = [];
  const published: { type: string; payload: unknown }[] = [];
  let broken = new Set<string>();
  let linkCount = 0;
  const linkKeys: string[] = [];

  const instanceOf = (name: string): object => {
    let instance = live.get(name);
    if (!instance) {
      const fragmentId = name.slice(id.length + 1);
      const Class = options.instances?.[fragmentId];
      if (!Class) throw new Error(`No fragment instance class for ${fragmentId}`);
      const own = instanceStorage.get(name) ?? new Map<string, unknown>();
      instanceStorage.set(name, own);
      instance = new Class(own);
      live.set(name, instance);
      instancesCreated.push(name);
    }
    return instance;
  };

  const host: AppRuntimeHost = {
    loadModule: (fragmentId) => {
      const module = options.modules[fragmentId];
      if (!module) throw new Error(`No module for ${fragmentId}`);
      return module;
    },
    connect: (name): InstanceLink => {
      const link = `${name}#${++linkCount}`;
      links.push(name);
      linkKeys.push(link);
      return {
        call: async (method, args) => {
          if (broken.has(link)) throw new Error(`The link ${link} is broken`);
          const instance = instanceOf(name) as Record<string, unknown>;
          const fn = instance[method];
          if (typeof fn !== "function") throw new Error(`No method ${method} on ${name}`);
          // Cloneable values only, both ways, as across a Durable Object boundary.
          return structuredClone(await fn.apply(instance, structuredClone(args)));
        },
      };
    },
    profile: { getSetting: (key) => structuredClone(options.profile?.[key]) },
    publish: (type, payload) => {
      published.push({ type, payload: structuredClone(payload) });
    },
  };
  const make = () => new AppRuntime({ id, storage, files, host });

  let runtime = make();
  return {
    storage,
    files,
    get runtime() {
      return runtime;
    },
    links,
    instancesCreated,
    published,
    breakLinks: () => {
      broken = new Set(linkKeys);
    },
    sleep: () => {
      runtime.sleep();
      live = new Map();
    },
    restart: () => {
      live = new Map();
      runtime = make();
    },
  };
}
