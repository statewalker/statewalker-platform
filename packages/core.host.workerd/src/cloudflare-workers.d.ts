// The part of `cloudflare:workers` the Workers use (workerd, CellB and wrangler provide the module).
declare module "cloudflare:workers" {
  export abstract class DurableObject<Env = unknown> {
    protected ctx: {
      id: { name?: string };
      storage: import("@statewalker/db-sqlite-do").DoSqlStorage & {
        setAlarm(at: number): Promise<void>;
        deleteAlarm(): Promise<void>;
      };
    };
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }

  /** A Workflow's class (worker.ts, fragment-worker.ts `FragmentWorkflow`). */
  export abstract class WorkflowEntrypoint<Env = unknown> {
    protected ctx: unknown;
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }

  /** A named entrypoint other Workers call over a service binding (fragment-worker.ts). */
  export abstract class WorkerEntrypoint<Env = unknown> {
    protected ctx: unknown;
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }
}
