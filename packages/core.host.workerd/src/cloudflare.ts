// The Cloudflare deployment (statewalker/statewalker-root#742, spec #732 user story 43): the app
// runtime's Worker plus one Worker per fragment server half, joined by service bindings. Host-free:
// the generator the build runs (an application's scripts/build.ts `buildCloudflare`) and the runtime's side of the
// bindings (worker.ts `cellEnv`); the fragment's side is fragment-worker.ts.
//
//   the app runtime's Worker   <prefix>              worker.ts: the edge, AppRuntimeDO and
//                                                    ProfileDO; a service binding per fragment Worker
//   a fragment's Worker        <prefix>-<id, dots    its FragmentDO (binding INSTANCE): one instance
//                              to hyphens>           per (app runtime, fragment), named
//                                                    "<app runtime>/<fragment id>" as on every host;
//                                                    its FragmentEntrypoint is what the binding calls
//
// A fragment that declares a Worker Loader (`bindings: { loader: true }`, statewalker-platform#413)
// gets one on its own Worker (`worker_loaders`, binding LOADER), and no other Worker does.
//
// Each fragment Worker binds back to the app runtime's Worker (RUNTIME_SERVICE, its
// RuntimeEntrypoint, #428): its instances' access checks and events. The bindings go both ways, so
// a first deployment puts the runtime's Worker up without its `services`, then the fragment
// Workers, then the runtime's Worker as generated (devkit.app.node's build.ts).
//
// A fragment's Worker has no public URL (`workers_dev: false`, no route): its instances are reached
// only through the app runtime, as on workerd and CellB, where they are not routed either.
//
// The configurations are generated from the catalog, never written by hand: the fragments with a
// server half get a Worker, the others run only in the app runtime's process. The gateway's keys
// (AUTH_PUBLIC_KEY, AUTH_SECRET_KEY) are not in them: a deployment sets them as secrets of the app
// runtime's Worker (`wrangler secret put`); an application's `node scripts/run.ts cloudflare` passes them as vars.

import type { CellNamespace, FragmentCell, MethodOf } from "@statewalker/core.host";
import {
  type Catalog,
  instanceOf,
  newCatalog,
  objectsOf,
  workflowBindingOf,
  workflowClassOf,
  workflowNameOf,
} from "@statewalker/core.sdk";
import {
  bigFilesBucket,
  checkWorkflows,
  shippedAssets,
  type WorkflowDeclaration,
  type WranglerAssets,
} from "./workerd-config.js";

/** What a fragment Worker's entrypoint answers over its service binding (fragment-worker.ts). */
export interface FragmentService {
  /** Runs `method` (one the fragment kind answers, core.host rpc.ts) on the instance `name`. */
  call(name: string, method: string, args: unknown[]): Promise<unknown>;
}

/** A Worker's wrangler configuration, as much of it as this deployment writes. */
export interface WranglerConfig {
  name: string;
  main: string;
  compatibility_date: string;
  compatibility_flags?: string[];
  /** The bundle is ours (an application's scripts/build.ts): wrangler uploads it as it is. */
  no_bundle: true;
  workers_dev?: boolean;
  durable_objects: { bindings: { name: string; class_name: string }[] };
  migrations: { tag: string; new_sqlite_classes: string[] }[];
  services?: { binding: string; service: string; entrypoint: string }[];
  worker_loaders?: { binding: string }[];
  /** The Worker's shipped files (`shippedAssets`). */
  assets?: WranglerAssets;
  /** The bucket of its big files (`bigFilesBucket`). */
  r2_buckets?: { binding: string; bucket_name: string }[];
  /** The Workflows the Worker runs (statewalker/statewalker-root#877): Cloudflare's own engine. */
  workflows?: { binding: string; name: string; class_name: string }[];
}

export interface CloudflareConfig {
  runtime: WranglerConfig;
  fragments: { id: string; binding: string; config: WranglerConfig }[];
}

export interface CloudflareOptions {
  /** The app runtime Worker's name, and the prefix of its fragment Workers' names. */
  prefix: string;
  compatibilityDate: string;
  /** The module file each configuration's `main` names (default "index.js"). */
  main?: string;
  /** Whether the application ships files for the fragment `id` (core.sdk shipped.ts): its Worker
   * then binds the folder `shipped` beside its configuration. */
  ships?(id: string): boolean;
  /** The R2 bucket of the big files (core.sdk big-files.ts), which the account has to have: bound to
   * the Workers of the fragments that declare them. Without it, they have no store here. */
  bucket?: string;
}

/** The entrypoint class of a fragment Worker that the runtime's service bindings name. */
export const FRAGMENT_ENTRYPOINT = "FragmentEntrypoint";

/** The entrypoint class of the app runtime's Worker that each fragment Worker's binding back
 * (RUNTIME_SERVICE) names: its instances' access checks and events reach the runtime (#428). */
export const RUNTIME_ENTRYPOINT = "RuntimeEntrypoint";

/** The app runtime methods a fragment Worker reaches over its binding back: those an instance
 * calls on every host (fragment-cell.ts), and no other: its access checks, its events, and its
 * jobs' start and reports to the runtime's job index (statewalker/statewalker-root#880). These
 * name a job only: the runtime reads the job back from that fragment's instance through the
 * pinned inbound path, and refuses a fragment it does not run, so a binding that names another
 * runtime forges nothing. */
export const RUNTIME_SERVICE_METHODS: readonly string[] = [
  "accessCheck",
  "trusts",
  "standing",
  "instanceEvent",
  "objectCall",
  "jobStarted",
  "jobUpdate",
  "jobStep",
];

/** What the app runtime Worker's entrypoint answers a fragment Worker (worker.ts). */
export interface RuntimeService {
  /** Runs `method`, one of RUNTIME_SERVICE_METHODS, on the app runtime `name`. */
  call(name: string, method: string, args: unknown[]): Promise<unknown>;
}

const WORKER_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** A fragment Worker's name: the prefix, then the fragment id with dots turned into hyphens. */
export const workerNameOf = (prefix: string, id: string) =>
  `${prefix}-${id.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`;

/** The app runtime part of an instance name of fragment `id`, or undefined when it is not one. */
export function runtimeOf(name: string, id: string): string | undefined {
  const instance = instanceOf(name);
  return instance?.fragmentId === id ? instance.appRuntime : undefined;
}

/** The app runtime Worker's binding to a fragment's Worker. */
export const fragmentBinding = (id: string) =>
  `FRAGMENT__${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;

/** The configurations of the app runtime's Worker and of each fragment Worker, from the catalog. */
export function cloudflareConfig(catalog: Catalog, options: CloudflareOptions): CloudflareConfig {
  const { prefix, compatibilityDate, main = "index.js", ships, bucket } = options;
  const named = (name: string) => {
    if (!WORKER_NAME.test(name))
      throw new Error(`"${name}" is not a Worker name (lowercase letters, digits, hyphens, ≤ 63)`);
    return name;
  };
  const taken = new Map<string, string>();
  const fragments = [...catalog.fragments.values()]
    .filter((f) => f.server && Object.keys(f.server).length > 0)
    .map((f) => {
      const binding = fragmentBinding(f.id);
      const name = named(workerNameOf(prefix, f.id));
      for (const key of [binding, name]) {
        const other = taken.get(key);
        if (other)
          throw new Error(`"${other}" and "${f.id}" would share the Worker or binding ${key}`);
        taken.set(key, f.id);
      }
      const config: WranglerConfig = {
        name,
        main,
        compatibility_date: compatibilityDate,
        no_bundle: true,
        workers_dev: false,
        durable_objects: { bindings: [{ name: "INSTANCE", class_name: "FragmentDO" }] },
        migrations: [{ tag: "v1", new_sqlite_classes: ["FragmentDO"] }],
        // back to the app runtime's Worker: the instances' access checks and events (#428)
        services: [
          { binding: "RUNTIME_SERVICE", service: named(prefix), entrypoint: RUNTIME_ENTRYPOINT },
        ],
        ...(f.bindings?.loader ? { worker_loaders: [{ binding: "LOADER" }] } : {}),
        ...(f.bindings?.shipped && ships?.(f.id) ? { assets: shippedAssets("shipped") } : {}),
        ...(f.bindings?.bigFiles && bucket ? { r2_buckets: [bigFilesBucket(bucket)] } : {}),
      };
      // its Workflows (statewalker/statewalker-root#879), each named after the deployment, as a
      // Workflow's name is the account's; its class of fragment-worker.ts `workflows` runs each
      const declared: WorkflowDeclaration[] = (f.bindings?.workflows ?? []).map((w) => ({
        binding: workflowBindingOf(f.id, w.name),
        name: workflowNameOf(`${prefix}.${f.id}`, w.name),
        className: workflowClassOf(f.id, w.name),
      }));
      if (declared.length) {
        checkWorkflows(declared, [
          "INSTANCE",
          "SHIPPED",
          "BIG_FILES",
          ...(f.bindings?.loader ? ["LOADER"] : []),
        ]);
        config.workflows = declared.map((w) => ({
          binding: w.binding,
          name: w.name,
          class_name: w.className,
        }));
      }
      // its Durable Object classes (statewalker/statewalker-root#940, #942), in its Worker beside
      // its instances, each created by a migration of its own: a class added later adds a tag
      const objects = objectsOf(newCatalog([], [f]));
      if (objects.length) {
        config.durable_objects.bindings.push(
          ...objects.map((o) => ({ name: o.binding, class_name: o.className })),
        );
        config.migrations.push(
          ...objects.map((o) => ({
            tag: `object:${o.className}`,
            new_sqlite_classes: [o.className],
          })),
        );
        // the classes' modules may import Node's built-ins (the harness's do)
        config.compatibility_flags = ["nodejs_compat"];
      }
      return { id: f.id, binding, config };
    });
  // a fragment's Workflows run in its Worker: one with no server half has none
  for (const f of catalog.fragments.values())
    if (f.bindings?.workflows?.length && !fragments.some((w) => w.id === f.id))
      throw new Error(`The fragment "${f.id}" has no Worker (no server half) to run its Workflows`);
  const runtime: WranglerConfig = {
    name: named(prefix),
    main,
    compatibility_date: compatibilityDate,
    no_bundle: true,
    durable_objects: {
      bindings: [
        { name: "RUNTIME", class_name: "AppRuntimeDO" },
        { name: "PROFILE", class_name: "ProfileDO" },
      ],
    },
    migrations: [{ tag: "v1", new_sqlite_classes: ["AppRuntimeDO", "ProfileDO"] }],
    services: fragments.map((f) => ({
      binding: f.binding,
      service: f.config.name,
      entrypoint: FRAGMENT_ENTRYPOINT,
    })),
  };
  return { runtime, fragments };
}

type FragmentNamespace = CellNamespace<FragmentCell, MethodOf<"fragment">>;
type FragmentStub = ReturnType<FragmentNamespace["getByName"]>;

/**
 * The app runtime's FRAGMENT namespace when its instances live in other Workers: an instance
 * "<app runtime>/<fragment id>" (or keyed, "<…>:<key>") is reached through the service binding of
 * its fragment's Worker (core.sdk `instanceOf`).
 */
export function fragmentsOverServices(env: object): FragmentNamespace {
  const bindings = env as Record<string, FragmentService | undefined>;
  return {
    getByName(name) {
      const id = instanceOf(name)?.fragmentId ?? "";
      return {
        call: (async (method: string, args: unknown[]) => {
          const service = bindings[fragmentBinding(id)];
          if (!service) throw new Error(`No Worker for fragment "${id}" in this deployment`);
          return service.call(name, method, args);
        }) as FragmentStub["call"],
        fetch: async () => new Response("Not found", { status: 404 }),
      };
    },
  };
}

/** The env a cell and the edge see: the Worker's own, with FRAGMENT over the service bindings when
 * the Worker has no FragmentDO namespace (the app runtime's Worker on Cloudflare). On workerd and
 * CellB the one Worker binds FRAGMENT itself, and its env is used as it is. */
export function cellEnv<E extends { FRAGMENT?: FragmentNamespace }>(
  env: E,
): E & { FRAGMENT: FragmentNamespace } {
  return env.FRAGMENT
    ? (env as E & { FRAGMENT: FragmentNamespace })
    : { ...env, FRAGMENT: fragmentsOverServices(env) };
}
