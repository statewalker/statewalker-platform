// The modules the tests' Worker imports that no package's types give here.

declare module "cloudflare:workers" {
  /** The Worker's bindings. */
  export const env: unknown;
  export abstract class WorkflowEntrypoint<Env = unknown> {
    protected ctx: unknown;
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }
}

// the part of @cloudflare/vitest-plugin's `cloudflare:test` the host uses
declare module "cloudflare:test" {
  export function evictDurableObject(
    stub: object,
    options?: { webSockets?: "close" | "hibernate" },
  ): Promise<void>;
  export function runDurableObjectAlarm(stub: object): Promise<boolean>;
}

/** The fragment under test as built (archived.ts): in the `archive` project only. */
declare module "virtual:statewalker/archive" {
  export const ARCHIVED:
    | {
        archive: import("@statewalker/core.host").StoredArchive;
        shared: import("@statewalker/core.host.workerd").SharedModulesMap;
      }
    | undefined;
}
