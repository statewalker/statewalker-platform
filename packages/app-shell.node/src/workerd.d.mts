/** The part of a `wrangler.jsonc` the workerd host reads. */
export interface WranglerConfig {
  readonly name: string;
  readonly main: string;
  readonly compatibility_date: string;
  readonly compatibility_flags?: readonly string[];
  readonly durable_objects?: {
    readonly bindings?: readonly { readonly name: string; readonly class_name: string }[];
  };
  readonly migrations?: readonly {
    readonly tag?: string;
    readonly new_classes?: readonly string[];
    readonly new_sqlite_classes?: readonly string[];
  }[];
  readonly services?: readonly {
    readonly binding: string;
    readonly service: string;
    readonly entrypoint?: string;
  }[];
  readonly vars?: Readonly<Record<string, unknown>>;
}

/** One Worker of the generated configuration. */
export interface WorkerdWorker {
  /** Its service name: the ingress's wrangler name, or a fragment's id. */
  readonly service: string;
  /** Its bundled ES module, relative to the configuration file (workerd reads an absolute path as an import path). */
  readonly bundle: string;
  readonly compatibilityDate: string;
  readonly compatibilityFlags: readonly string[];
  readonly durableObjects: readonly {
    readonly binding: string;
    readonly className: string;
    readonly sql: boolean;
  }[];
  readonly services: readonly {
    readonly binding: string;
    readonly service: string;
    readonly entrypoint?: string;
  }[];
  readonly vars: Readonly<Record<string, string>>;
}

/** The fragments of a catalog, as far as the workerd host reads them. */
export interface WorkerdCatalog {
  readonly fragments: readonly {
    readonly manifest: {
      readonly id: string;
      readonly aspects?: { readonly server?: unknown; readonly [aspect: string]: unknown };
    };
  }[];
}

/** A parsed Worker project and its bundle. */
export interface WorkerProject {
  readonly config: WranglerConfig;
  readonly bundle: string;
}

export interface WorkersOptions {
  readonly catalog: WorkerdCatalog;
  readonly ingress: WorkerProject;
  /** Each fragment's Worker, by fragment id. */
  readonly fragments: Readonly<Record<string, WorkerProject>>;
}

/** A Worker from its wrangler config and its bundle. */
export function workerOf(service: string, config: WranglerConfig, bundle: string): WorkerdWorker;

/** The ingress, then one Worker per catalog fragment with a server half. */
export function workersOf(options: WorkersOptions): WorkerdWorker[];

/** The `.capnp` configuration serving the first Worker on `address`. */
export function workerdConfig(options: {
  readonly workers: readonly WorkerdWorker[];
  readonly data: string;
  readonly address: string;
}): string;

/**
 * A Worker project: its directory (its wrangler.jsonc, whose `main` is bundled), or its directory
 * and another entry module (a test wrapping its classes, say).
 */
export type WorkerdProject = string | { readonly dir: string; readonly main?: string };

export interface WorkerdHostOptions {
  readonly catalog: WorkerdCatalog;
  /** The ingress Worker's project. */
  readonly ingress: WorkerdProject;
  /** Each fragment's project, by fragment id. */
  readonly fragments: Readonly<Record<string, WorkerdProject>>;
  /** Where the Durable Objects are kept; it outlives a restart. */
  readonly data: string;
  /** Where the bundles and config.capnp are written. */
  readonly out: string;
  /** The port on 127.0.0.1; a free one by default. */
  readonly port?: number;
}

export interface WorkerdHost {
  /** `http://127.0.0.1:<port>`. */
  readonly url: string;
  readonly configPath: string;
  /** Starts `workerd serve`, and resolves once it answers. */
  start(): Promise<void>;
  /** Stops it, and resolves once the port answers no more. */
  stop(): Promise<void>;
  /** What workerd printed so far. */
  output(): string;
}

export function workerdHost(options: WorkerdHostOptions): Promise<WorkerdHost>;
