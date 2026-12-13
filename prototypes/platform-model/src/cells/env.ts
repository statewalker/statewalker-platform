// PROTOTYPE: what a cell sees of its host: three Durable Object namespaces, reached by name, one
// RPC method each (`call(method, args)`). The Worker (hosts/worker.ts) and the in-process host
// (hosts/local-host.ts) give the same shape.

export interface CellStub {
  call(method: string, args?: unknown[]): Promise<unknown>;
  /** The Durable Object's fetch (on the Worker hosts: the runtime's WebSocket upgrades). */
  fetch(request: Request): Promise<Response>;
}

export interface CellNamespace {
  getByName(name: string): CellStub;
}

export interface Env {
  RUNTIME: CellNamespace;
  FRAGMENT: CellNamespace;
  PROFILE: CellNamespace;
}
