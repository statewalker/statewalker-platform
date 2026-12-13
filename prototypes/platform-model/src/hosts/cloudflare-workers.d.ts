// The part of `cloudflare:workers` the Worker uses (workerd and CellB provide the module).
declare module "cloudflare:workers" {
  export abstract class DurableObject<Env = unknown> {
    protected ctx: { storage: import("@statewalker/db-sqlite-do").DoSqlStorage };
    protected env: Env;
    constructor(ctx: unknown, env: Env);
  }
}
