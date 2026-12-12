// A stand-in for the Workers runtime's `cloudflare:workers` (vitest aliases it): the base classes
// keep `ctx` and `env` as the runtime's do. Only for tests of `src/worker.ts` in Node.
export class DurableObject<Env = unknown> {
  constructor(
    protected readonly ctx: unknown,
    protected readonly env: Env,
  ) {}
}

export class WorkerEntrypoint<Env = unknown> {
  constructor(
    protected readonly ctx: unknown,
    protected readonly env: Env,
  ) {}
}
