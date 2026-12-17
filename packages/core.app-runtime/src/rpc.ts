// PROTOTYPE: the methods each Durable Object answers, by who may call them (the consolidated
// spec's T1: one edge, explicit RPC interfaces instead of calling any method of a cell by name).
//
//   edge      what the edge calls (core.edge), with the request's token: `entry` runs one
//             of `public` once the authorizer allows it, `admit` lets a connection in
//   public    the public API (/api/runtime/<method>, the content route): reached through `entry`
//             only from outside; the in-process host's `api` calls them directly (tests)
//   internal  Durable Object to Durable Object: the app runtime calls its profile and its
//             fragments' instances (and the host, the runtime's `alarm`); nothing outside
//             reaches them
//   debug     inspection for the scenario and tests (/debug/<kind>/<method>), served only when
//             the Worker's DEBUG_API is "1": a profile's disk, a fragment instance's wakes, any
//             adapter of a runtime
//
// Every host dispatches through `dispatch`, so a method in none of the lists fails the same way
// on workerd, CellB and in process.

export const METHODS = {
  runtime: {
    edge: ["entry", "admit"],
    public: [
      "run",
      "attach",
      "describe",
      "commands",
      "tools",
      "tool",
      "clientModules",
      "create",
      "install",
      "remove",
      "upgrade",
      "removeRuntime",
      "restoreRuntime",
      "exportRuntime",
      "importRuntime",
      "share",
      "revoke",
      "setRules",
      "consent",
      "readContent",
      "writeContent",
    ],
    internal: ["alarm", "accessCheck"],
    debug: ["call", "open", "adapters", "setting", "setSetting", "views", "dump", "audit"],
  },
  fragment: {
    edge: [],
    public: [],
    internal: ["invoke", "purge"],
    debug: ["stats", "dump"],
  },
  profile: {
    edge: [],
    public: [],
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
export const isPublic = (method: string) => listed("runtime", "public", method);

/** Runs `method` of a cell if its kind answers it; throws otherwise. */
export function dispatch(kind: Kind, cell: object, method: string, args: unknown[]): unknown {
  const answered = (Object.keys(METHODS[kind]) as (keyof (typeof METHODS)[Kind])[]).some((list) =>
    listed(kind, list, method),
  );
  const fn = (cell as Record<string, unknown>)[method];
  if (!answered || typeof fn !== "function") throw new Error(`No method "${method}" on a ${kind}`);
  return fn.apply(cell, args);
}

/** Where a JSON call goes: the public API for its methods, the debug route otherwise. */
export const apiPath = (kind: Kind, method: string) =>
  kind === "runtime" && isPublic(method) ? `/api/runtime/${method}` : `/debug/${kind}/${method}`;

/** The content route of a runtime: a resource's bytes (GET), or new ones (PUT). */
export const contentPath = (runtime: string, uri: string) =>
  `/api/runtime/content?name=${encodeURIComponent(runtime)}&uri=${encodeURIComponent(uri)}`;

/** A connection's address under the edge: `/ws/<kind>/<runtime>` (kind `runtime`, `events` or
 * `storage`), or undefined for any other path. */
export function connectionOf(
  pathname: string,
): { kind: "runtime" | "events" | "storage"; name: string } | undefined {
  const [, root, kind = "", name = ""] = pathname.split("/");
  if (root !== "ws" || !name) return undefined;
  if (kind !== "runtime" && kind !== "events" && kind !== "storage") return undefined;
  return { kind, name: decodeURIComponent(name) };
}
