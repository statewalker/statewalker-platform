// The part of `cloudflare:workers` that `worker.ts` uses: the module every Workers runtime
// (workerd, CellB, Cloudflare) provides. Declared here so that the kernel needs no Workers types.
declare module "cloudflare:workers" {
  export abstract class DurableObject<Env = unknown> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }

  export abstract class WorkerEntrypoint<Env = unknown> {
    protected readonly ctx: unknown;
    protected readonly env: Env;
    constructor(ctx: unknown, env: Env);
  }

  export interface DurableObjectStorage {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
  }

  export interface DurableObjectState {
    readonly id: { readonly name?: string; toString(): string };
    readonly storage: DurableObjectStorage;
    acceptWebSocket(socket: WebSocket, tags?: string[]): void;
    getWebSockets(tag?: string): WebSocket[];
  }
}
