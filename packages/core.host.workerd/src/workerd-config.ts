// The workerd host's configuration (statewalker/statewalker-root#877): the `config.capnp` that
// `workerd serve` runs an application's Worker from, generated here and nowhere else (the devkit's
// workerd host writes it). Host-free: text in, text out; the caller writes the file and creates
// the directories it names (`disks`).
//
// With Workflows (ADR jobs-as-workflows, decision 2), the config runs workerd's own engine, as
// `workerd serve` writes it for a wrangler `workflows` entry (workerd's cli/wrangler.rs):
//
//   <name>-workflows          the engine: a Worker on the bundled module /workerd/workflows.js,
//                             its `Engine` the actor class of every Workflow's instances, its
//                             `WorkflowBinding` the Workflow API; bound to each Workflow's
//                             instances (`workflow:<workflow>`, the namespace
//                             miniflare-workflows-<workflow> of the app's Worker) and WORKFLOWS
//   <name>-workflows-storage  its disk, <data>/workflows: the instances
//   the app's Worker          `workflowsEngine` names the engine and each Workflow's class; each
//                             Workflow's binding wraps cloudflare-internal:workflows-api over the
//                             engine's WorkflowBinding, `{workflow}` in its props
//
// The engine is experimental in workerd: the config then needs `--experimental` (`args`).

import { type Catalog, LOADED_WORKFLOW, objectsOf, workflowsOf } from "@statewalker/core.sdk";

/** A Workflow a Worker runs: its binding in the Worker's env, its name, and the class extending
 * `WorkflowEntrypoint` the Worker exports. */
export interface WorkflowDeclaration {
  binding: string;
  name: string;
  className: string;
}

/** A Durable Object class the Worker exports, and its binding. */
export interface DurableObjectDeclaration {
  binding: string;
  className: string;
}

export interface WorkerdConfigOptions {
  /** The application's name: its Durable Objects' unique keys and the engine's service name. */
  name: string;
  /** The Worker's modules: an ES module or a WASM module, each a file beside the config. */
  modules: { name: string; esModule?: string; wasm?: string }[];
  compatibilityDate: string;
  /** Where the socket listens: "127.0.0.1:8799". */
  address: string;
  /** The directory of the Durable Objects' storage (and of the Workflows' instances, in
   * `<data>/workflows`). */
  data: string;
  /** The Worker's Durable Objects (default: the app runtime's three). */
  durableObjects?: DurableObjectDeclaration[];
  /** Text bindings of the Worker (its variables). */
  vars?: Record<string, string>;
  /** The Worker's Workflows, run by workerd's engine. */
  workflows?: WorkflowDeclaration[];
  /** Which addresses the Worker's outgoing requests may reach (default: public ones only). */
  network?: string[];
  /** Whether the Worker has a Worker Loader, bound as `LOADER` (workerd's `workerLoader`): what
   * the fragments that declare `bindings: { loader: true }` get as `ctx.loader`. `memoryMb`: the
   * most memory of each Worker it loads, in MiB; one over it ends alone, where without a limit (0)
   * it can end the whole process. Default: `LOADED_WORKER_MEMORY_MB`. */
  loader?: boolean | { memoryMb?: number };
  /** The directory of the application's shipped files (core.sdk shipped.ts), read-only, bound as
   * `SHIPPED`. */
  shipped?: string;
  /** Whether the Worker has a store for big files (core.sdk big-files.ts), bound as `BIG_FILES`:
   * workerd's own R2, its objects in `<data>/big-files`. */
  bigFiles?: boolean;
}

/** The catalog's Workflows as the app runtime's Worker runs them on workerd and CellB
 * (statewalker/statewalker-root#879): each named and bound as core.sdk `workflowsOf` says,
 * each run by its own class of the Worker's `workflows` (worker.ts). */
export const catalogWorkflows = (catalog: Catalog): WorkflowDeclaration[] =>
  workflowsOf(catalog).map((w) => ({
    binding: w.binding,
    name: w.workflow,
    className: w.className,
  }));

/** The catalog's Workflows as a wrangler configuration's `workflows` declares them, for CellB on
 * Node, on Bun and in a browser, which run the app runtime's Worker from one. */
export const wranglerWorkflows = (
  catalog: Catalog,
): { binding: string; name: string; class_name: string }[] =>
  catalogWorkflows(catalog).map((w) => ({
    binding: w.binding,
    name: w.name,
    class_name: w.className,
  }));

/**
 * A wrangler configuration with the catalog's fragments' Durable Object classes added
 * (statewalker/statewalker-root#940; core.sdk `objectsOf`), for CellB on Node, on Bun and in a
 * browser: each bound under its `objectBindingOf` name, its class created by a migration of its own
 * (tag `object:<class>`), so a class added later adds a tag and the others stay as they were.
 */
export function withWranglerObjects<
  C extends {
    durable_objects?: { bindings?: { name: string; class_name: string }[] };
    migrations?: { tag: string; new_sqlite_classes?: string[] }[];
  },
>(catalog: Catalog, config: C): C {
  const objects = objectsOf(catalog);
  if (!objects.length) return config;
  const bindings = config.durable_objects?.bindings ?? [];
  const migrations = config.migrations ?? [];
  return {
    ...config,
    durable_objects: {
      ...config.durable_objects,
      bindings: [
        ...bindings,
        ...objects
          .filter((o) => !bindings.some((b) => b.name === o.binding))
          .map((o) => ({ name: o.binding, class_name: o.className })),
      ],
    },
    migrations: [
      ...migrations,
      ...objects
        .filter((o) => !migrations.some((m) => m.tag === `object:${o.className}`))
        .map((o) => ({ tag: `object:${o.className}`, new_sqlite_classes: [o.className] })),
    ],
  };
}

/** A wrangler configuration's `assets` for the application's shipped files (core.sdk shipped.ts) in
 * `directory`: only the Worker's own binding reads them, no request is answered with one. */
export const shippedAssets = (directory: string): WranglerAssets => ({
  directory,
  binding: "SHIPPED",
  html_handling: "none",
  not_found_handling: "none",
  run_worker_first: true,
});

/** Whether a fragment of `catalog` keeps big files (core.sdk big-files.ts): its host then has a store
 * for them. */
export const wantsBigFiles = (catalog: Catalog): boolean =>
  [...catalog.fragments.values()].some((f) => f.bindings?.bigFiles);

/** A wrangler configuration's `r2_buckets` entry for the big files, in the bucket `name`. */
export const bigFilesBucket = (name: string): { binding: string; bucket_name: string } => ({
  binding: "BIG_FILES",
  bucket_name: name,
});

/** A wrangler configuration with the store of big files bound, when a fragment of `catalog` keeps
 * some: for CellB on Node, on Bun and in a browser, which keep them beside the objects' storage. */
export function withWranglerBigFiles<
  C extends { r2_buckets?: { binding: string; bucket_name: string }[] },
>(catalog: Catalog, config: C, bucket = "big-files"): C {
  const own = config.r2_buckets ?? [];
  if (!wantsBigFiles(catalog) || own.some((b) => b.binding === "BIG_FILES")) return config;
  return { ...config, r2_buckets: [...own, bigFilesBucket(bucket)] };
}

/** Static assets, as much of a wrangler configuration's `assets` as the platform writes. */
export interface WranglerAssets {
  directory: string;
  binding: string;
  html_handling: "none";
  not_found_handling: "none";
  run_worker_first: true;
}

/** The catalog's fragments' Durable Object classes (statewalker/statewalker-root#940, #942; core.sdk
 * `objectsOf`), as the app runtime's Worker exports them (the devkit's build) and binds them under
 * their `objectBindingOf` names, beside its own (`RUNTIME_DURABLE_OBJECTS`). */
export const catalogObjects = (catalog: Catalog): DurableObjectDeclaration[] =>
  objectsOf(catalog).map((o) => ({ binding: o.binding, className: o.className }));

/** The host's archive store (worker.ts `ArchiveStoreDO`, statewalker/statewalker-root#980): an
 * application that installs fragments from it binds it beside `RUNTIME_DURABLE_OBJECTS`. Not one
 * of them by default: an entry that doesn't export the class would not start. */
export const ARCHIVE_STORE_OBJECT: DurableObjectDeclaration = {
  binding: "STORE",
  className: "ArchiveStoreDO",
};

/** The host's one Workflow of the fragments it loads at run time (worker.ts `FragmentWorkflow`,
 * statewalker/statewalker-root#983; ADR generic-fragment-do-and-run-time-loaded-code point 6): an
 * application that installs fragments from the store declares it once, whatever their Workflows.
 * Not declared by default, as `ARCHIVE_STORE_OBJECT`. */
export const FRAGMENT_WORKFLOW: WorkflowDeclaration = {
  binding: "FRAGMENT_WORKFLOW",
  name: LOADED_WORKFLOW,
  className: "FragmentWorkflow",
};

/** The app runtime Worker's Durable Objects (worker.ts). */
export const RUNTIME_DURABLE_OBJECTS: DurableObjectDeclaration[] = [
  { binding: "RUNTIME", className: "AppRuntimeDO" },
  { binding: "FRAGMENT", className: "FragmentDO" },
  { binding: "PROFILE", className: "ProfileDO" },
];

/** A Workflow's name, as workerd and Cloudflare take it. */
const WORKFLOW_NAME = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}$/;
/** A binding's name: an identifier, as the Worker's env holds it. */
const BINDING = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** The engine keeps each Workflow's instances in a namespace of this name (workerd's
 * `workflow_namespace_key`). */
const workflowNamespace = (workflow: string) => `miniflare-workflows-${workflow}`;

/** A Cap'n Proto text literal. */
const text = (s: string) => JSON.stringify(s);

/** The memory limit (MiB) of each Worker the platform's Worker Loader loads: what an application's
 * wrangler.jsonc sets for CellB too (`limits.memory_mb`). */
export const LOADED_WORKER_MEMORY_MB = 512;

/** Checks a Worker's Workflows: names Cloudflare and workerd take, no name or binding twice. */
export function checkWorkflows(workflows: WorkflowDeclaration[], taken: string[] = []): void {
  const names = new Set<string>();
  const bindings = new Set(taken);
  for (const w of workflows) {
    if (!WORKFLOW_NAME.test(w.name))
      throw new Error(
        `"${w.name}" is not a Workflow name (letters, digits, "_" and "-", ≤ 64, not starting with "-")`,
      );
    if (!BINDING.test(w.binding)) throw new Error(`"${w.binding}" is not a binding name`);
    if (names.has(w.name)) throw new Error(`The Workflow "${w.name}" is declared twice`);
    if (bindings.has(w.binding)) throw new Error(`The binding "${w.binding}" is taken`);
    names.add(w.name);
    bindings.add(w.binding);
  }
}

/**
 * workerd's configuration for an application's Worker: `capnp`, the config file's text; `args`,
 * the `workerd` arguments that serve it from `file` (`--experimental` with Workflows, a Worker
 * Loader or big files); `disks`,
 * the directories it stores in, which the caller creates.
 */
export function workerdConfig(options: WorkerdConfigOptions): {
  capnp: string;
  args: (file: string) => string[];
  disks: string[];
} {
  const {
    name,
    modules,
    compatibilityDate,
    address,
    data,
    durableObjects = RUNTIME_DURABLE_OBJECTS,
    vars = {},
    workflows = [],
    network,
    loader = false,
    shipped,
    bigFiles = false,
  } = options;
  checkWorkflows(workflows, [
    ...durableObjects.map((d) => d.binding),
    ...Object.keys(vars),
    ...(loader ? ["LOADER"] : []),
    ...(shipped ? ["SHIPPED"] : []),
    ...(bigFiles ? ["BIG_FILES"] : []),
  ]);
  const memoryMb =
    (typeof loader === "object" ? loader.memoryMb : undefined) ?? LOADED_WORKER_MEMORY_MB;
  const engine = `${name}-workflows`;
  const engineDisk = `${data}/workflows`;
  /** The Workflow API of `workflow`: the engine's WorkflowBinding, the Workflow in its props. */
  const api = (workflow: string) =>
    `(name = ${text(engine)}, entrypoint = "WorkflowBinding", props = (json = ${text(JSON.stringify({ workflow }))}))`;
  const services = [
    `(name = "app", worker = .app)`,
    `(name = "disk", disk = (path = ${text(data)}, writable = true))`,
    ...(shipped ? [`(name = "shipped", disk = (path = ${text(shipped)}, writable = false))`] : []),
    ...(bigFiles
      ? [
          `(name = "blobs", bucket = (path = "big-files", localDisk = "disk"))`,
          `(name = "r2", worker = .r2)`,
        ]
      : []),
    ...(network
      ? [`(name = "internet", network = (allow = [${network.map(text).join(", ")}]))`]
      : []),
    ...(workflows.length
      ? [
          `(name = ${text(engine)}, worker = .engine)`,
          `(name = ${text(`${engine}-storage`)}, disk = (path = ${text(engineDisk)}, writable = true))`,
        ]
      : []),
  ];
  const module = (m: WorkerdConfigOptions["modules"][number]) =>
    m.wasm !== undefined
      ? `(name = ${text(m.name)}, wasm = embed ${text(m.wasm)})`
      : `(name = ${text(m.name)}, esModule = embed ${text(m.esModule ?? m.name)})`;
  const bindings = [
    ...durableObjects.map(
      (d) => `(name = ${text(d.binding)}, durableObjectNamespace = ${text(d.className)})`,
    ),
    ...workflows.map(
      (w) =>
        `(name = ${text(w.binding)}, wrapped = (moduleName = "cloudflare-internal:workflows-api", innerBindings = [ (name = "fetcher", service = ${api(w.name)}) ]))`,
    ),
    ...Object.entries(vars).map(([k, v]) => `(name = ${text(k)}, text = ${text(v)})`),
    ...(loader ? [`(name = "LOADER", workerLoader = (limits = (memoryMb = ${memoryMb})))`] : []),
    ...(shipped ? [`(name = "SHIPPED", service = "shipped")`] : []),
    ...(bigFiles
      ? [
          `(name = "BIG_FILES", r2Bucket = (name = "r2", props = (json = ${text(JSON.stringify({ bucket: "big-files" }))})))`,
        ]
      : []),
  ];
  const app = [
    `modules = [ ${modules.map(module).join(", ")} ]`,
    `compatibilityDate = ${text(compatibilityDate)}`,
    `durableObjectNamespaces = [ ${durableObjects
      .map(
        (d) =>
          `(className = ${text(d.className)}, uniqueKey = ${text(`${name}-${d.className}`)}, enableSql = true)`,
      )
      .join(", ")} ]`,
    `durableObjectStorage = (localDisk = "disk")`,
    `bindings = [ ${bindings.join(",\n               ")} ]`,
    ...(workflows.length
      ? [
          `workflowsEngine = (actorClass = (name = ${text(engine)}, entrypoint = "Engine"),
                     workflows = [ ${workflows
                       .map(
                         (w) =>
                           `(className = ${text(w.className)}, name = ${text(w.name)}, bindingService = ${api(w.name)})`,
                       )
                       .join(",\n                                   ")} ])`,
        ]
      : []),
  ];
  const engineWorker = `
const engine :Workerd.Worker = (
  modules = [ (name = "workflows.js", bundled = "/workerd/workflows.js") ],
  compatibilityDate = ${text(compatibilityDate)},${
    compatibilityDate < "2026-05-14"
      ? `
  # a step's NonRetryableError keeps its message, as on Cloudflare (the default from 2026-05-14)
  compatibilityFlags = ["workflows_preserve_non_retryable_error_message"],`
      : ""
  }
  durableObjectStorage = (localDisk = ${text(`${engine}-storage`)}),
  bindings = [ ${[
    ...workflows.map(
      (w) =>
        `(name = ${text(`workflow:${w.name}`)}, durableObjectNamespace = (className = ${text(workflowNamespace(w.name))}, serviceName = "app"))`,
    ),
    `(name = "WORKFLOWS", json = ${text(JSON.stringify(Object.fromEntries(workflows.map((w) => [w.name, {}]))))})`,
  ].join(",\n               ")} ],
);
`;
  // workerd's own R2, over a directory of the data folder
  const r2Worker = `
const r2 :Workerd.Worker = (
  modules = [ (name = "r2.js", bundled = "/workerd/r2.js") ],
  compatibilityDate = ${text(compatibilityDate)},
  bindings = [ (name = "BLOBS", service = "blobs") ],
);
`;
  const capnp = `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [ ${services.join(",\n               ")} ],
  sockets = [ (name = "http", address = ${text(address)}, http = (), service = "app") ],
);
const app :Workerd.Worker = (
  ${app.join(",\n  ")},
);
${workflows.length ? engineWorker : ""}${bigFiles ? r2Worker : ""}`;
  return {
    capnp,
    args: (file) => [
      "serve",
      file,
      ...(workflows.length || loader || bigFiles ? ["--experimental"] : []),
    ],
    disks: [data, ...(workflows.length ? [engineDisk] : [])],
  };
}
