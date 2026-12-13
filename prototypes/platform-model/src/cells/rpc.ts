// PROTOTYPE: the methods each Durable Object answers, by who may call them (the consolidated
// spec's T1: one edge, explicit RPC interfaces instead of calling any method of a cell by name).
//
//   edge      the public JSON API (/api/runtime/<method>, src/hosts/edge.ts): the app runtime only
//   host      the Worker's own routes (the content route: a resource's bytes)
//   internal  Durable Object to Durable Object: the app runtime calls its profile and its
//             fragments' instances; nothing outside reaches them
//   debug     inspection for the scenario and tests (/debug/<kind>/<method>), served only when
//             the Worker's DEBUG_API is "1": a profile's disk, a fragment instance's wakes, any
//             adapter of a runtime
//
// Every host dispatches through `dispatch`, so a method in none of the lists fails the same way
// on workerd, CellB and in process.

export const METHODS = {
  runtime: {
    edge: ["run", "describe", "commands", "clientModules", "create", "install", "remove"],
    host: ["readContent", "writeContent"],
    internal: [],
    debug: ["call", "open", "adapters", "setting", "setSetting", "views", "dump"],
  },
  fragment: {
    edge: [],
    host: [],
    internal: ["invoke"],
    debug: ["stats", "dump"],
  },
  profile: {
    edge: [],
    host: [],
    internal: [
      "getSetting",
      "setSetting",
      "vaultHeader",
      "vaultCreate",
      "vaultPut",
      "vaultGet",
      "vaultDelete",
      "vaultKeys",
    ],
    debug: ["settings", "dump"],
  },
} as const;

export type Kind = keyof typeof METHODS;

/** Every method a Durable Object of this kind answers, whoever calls. */
export type MethodOf<K extends Kind> = {
  [L in keyof (typeof METHODS)[K]]: (typeof METHODS)[K][L] extends readonly (infer M)[] ? M : never;
}[keyof (typeof METHODS)[K]];

export const isKind = (kind: string): kind is Kind => Object.hasOwn(METHODS, kind);

const listed = (kind: Kind, list: keyof (typeof METHODS)[Kind], method: string) =>
  (METHODS[kind][list] as readonly string[]).includes(method);

/** A method of the public JSON API. */
export const isEdge = (method: string) => listed("runtime", "edge", method);

/** Runs `method` of a cell if its kind answers it; throws otherwise. */
export function dispatch(kind: Kind, cell: object, method: string, args: unknown[]): unknown {
  const answered = (Object.keys(METHODS[kind]) as (keyof (typeof METHODS)[Kind])[]).some((list) =>
    listed(kind, list, method),
  );
  const fn = (cell as Record<string, unknown>)[method];
  if (!answered || typeof fn !== "function") throw new Error(`No method "${method}" on a ${kind}`);
  return fn.apply(cell, args);
}

/** Where a JSON call goes: the public API for the edge's methods, the debug route otherwise. */
export const apiPath = (kind: Kind, method: string) =>
  kind === "runtime" && isEdge(method) ? `/api/runtime/${method}` : `/debug/${kind}/${method}`;

/** The content route of a runtime: a resource's bytes (GET), or new ones (PUT). */
export const contentPath = (runtime: string, uri: string) =>
  `/api/runtime/content?name=${encodeURIComponent(runtime)}&uri=${encodeURIComponent(uri)}`;
