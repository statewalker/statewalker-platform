// The applications a test file runs inside workerd. The Worker's classes are fixed before any test
// runs, and each test starts an application of its own fragments: so the Worker (main.ts) has one
// Durable Object class per kind and one Workflow, and each object finds, by the application its name
// starts with ("<application>|<name>"), the real class for that application's catalog
// (core.host.workerd `runtimeWorker`). The tests run in the Worker's own isolate, which holds the
// catalogs: fragments are code, and no binding could carry them.

import { ARCHIVED } from "virtual:statewalker/archive";
import type { BuiltArchive, Env } from "@statewalker/core.host";
import { type RuntimeWorker, runtimeWorker } from "@statewalker/core.host.workerd/worker";
import { type Catalog, workflowsOf } from "@statewalker/core.sdk";

/** A Durable Object namespace, as the applications use it. */
export interface Namespace {
  getByName(name: string): object;
}
/** The Worker's bindings (index.ts), shared by every application. */
export interface TestEnv {
  RUNTIME: Namespace;
  FRAGMENT: Namespace;
  PROFILE: Namespace;
  STORE: Namespace;
  ADDRESSES: Namespace;
  WORKFLOW: {
    create(options: { id: string; params: unknown }): Promise<object>;
    get(id: string): Promise<object>;
  };
  LOADER: object;
  BIG_FILES: object;
}
const KINDS = ["RUNTIME", "FRAGMENT", "PROFILE", "STORE", "ADDRESSES"] as const;

export interface TestedApplication {
  /** The archive its runtimes run the fragment under test from, if any. */
  archive: BuiltArchive | undefined;
  worker: RuntimeWorker;
  /** The bindings its objects see: its own objects only, under the names a host gives them. */
  envOf(base: TestEnv): Env;
  /** The objects it reached, "<binding>|<name>": those `sleep` evicts. */
  reached: Set<string>;
  /** The alarms its objects set: "<kind>:<name>" -> when (ms). */
  alarms: Map<string, number>;
}

const SEPARATOR = "|";
/** Why an object that `restart` ended was ended. */
export const RESTARTED = "restarted by its test host";
export const nameIn = (application: string, name: string) => `${application}${SEPARATOR}${name}`;

/** The application and the name within it of an object, or a Workflow's instance. */
export function placeOf(id: string | undefined): { application: string; name: string } {
  const at = id?.indexOf(SEPARATOR) ?? -1;
  if (!id || at < 0) throw new Error(`"${id}" is not an object of a test application`);
  return { application: id.slice(0, at), name: id.slice(at + 1) };
}

// one map for the isolate, however often this module is loaded in it
const key = Symbol.for("@statewalker/devkit.app.node/vitest");
const holder = globalThis as unknown as Record<symbol, Map<string, TestedApplication> | undefined>;
holder[key] ??= new Map();
const applications = holder[key];

export const hasApplication = (id: string) => applications.has(id);

export function applicationOf(id: string): TestedApplication {
  const found = applications.get(id);
  if (!found) throw new Error(`No test application "${id}" in this test file`);
  return found;
}

/** Starts (or starts again, over the same objects) the application `id` of `catalog`. */
export function addApplication(
  id: string,
  catalog: Catalog,
  vars: Record<string, unknown>,
  archive: BuiltArchive | undefined,
): TestedApplication {
  const reached = new Set<string>();
  const alarms = applications.get(id)?.alarms ?? new Map<string, number>();
  const worker = runtimeWorker(catalog, {
    ...(archive && ARCHIVED ? { shared: ARCHIVED.shared } : {}),
    alarms: ({ ctx, kind }) => {
      const at = `${kind}:${placeOf(ctx.id.name).name}`;
      return {
        set: (when) => {
          alarms.set(at, when);
          void ctx.storage.setAlarm(when);
        },
        delete: () => {
          alarms.delete(at);
          void ctx.storage.deleteAlarm();
        },
      };
    },
  });
  const envOf = (base: TestEnv) => ({
    LOADER: base.LOADER,
    BIG_FILES: base.BIG_FILES,
    ...vars,
    ...Object.fromEntries(
      KINDS.map((binding) => [
        binding,
        {
          getByName(name: string) {
            reached.add(`${binding}${SEPARATOR}${name}`);
            return base[binding].getByName(nameIn(id, name));
          },
        },
      ]),
    ),
    // each of the catalog's Workflows over the Worker's one: its instances carry whose they are
    ...Object.fromEntries(
      [
        ...workflowsOf(catalog),
        ...(archive ? [{ binding: "FRAGMENT_WORKFLOW", className: "FragmentWorkflow" }] : []),
      ].map(({ binding, className }) => [
        binding,
        {
          create: (options: { id?: string; params?: unknown } = {}) =>
            base.WORKFLOW.create({
              id: options.id ?? crypto.randomUUID(),
              params: { application: id, className, params: options.params },
            }),
          get: (instance: string) => base.WORKFLOW.get(instance),
        },
      ]),
    ),
  });
  const application = {
    archive,
    worker,
    envOf: envOf as unknown as TestedApplication["envOf"],
    reached,
    alarms,
  };
  applications.set(id, application);
  return application;
}
