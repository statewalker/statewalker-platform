// PROTOTYPE: the methods each Durable Object answers, by who may call them (the consolidated
// spec's T1: one edge, explicit RPC interfaces instead of calling any method of a cell by name).
//
//   edge      what the edge calls (./edge), with the request's token: `entry` runs one
//             of `public` once the authorizer allows it, `admit` lets a connection in; of a
//             profile, how its person signs in, which no runtime may ask or change; of a
//             runtime, the invites made in it (./edge/sign-in)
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
    edge: ["entry", "admit", "visit", "recordInvite", "inviteOf", "answerInvite", "register"],
    public: [
      "run",
      "attach",
      "describe",
      "commands",
      "tools",
      "instructions",
      "tool",
      "httpCommand",
      "httpRoute",
      "forward",
      "openapi",
      "card",
      "rename",
      "clientModules",
      "clientHalf",
      "create",
      "install",
      "remove",
      "upgrade",
      "upgradeFragment",
      "archives",
      "uploadArchive",
      "removeArchive",
      "removeRuntime",
      "leaveRuntime",
      "restoreRuntime",
      "exportRuntime",
      "importRuntime",
      "parts",
      "canTake",
      "share",
      "revoke",
      "setRules",
      "invites",
      "cancelInvite",
      "consent",
      "readContent",
      "writeContent",
    ],
    internal: [
      "alarm",
      "accessCheck",
      "trusts",
      "standing",
      "instanceEvent",
      "objectCall",
      "resolvedOf",
      "jobStarted",
      "jobUpdate",
      "jobStep",
      "settle",
      "leave",
      "adopt",
      "arrived",
      "expects",
      "mover",
      "revocations",
    ],
    debug: [
      "call",
      "open",
      "adapters",
      "setting",
      "setSetting",
      "views",
      "dump",
      "audit",
      "supervision",
      "reportUse",
    ],
  },
  fragment: {
    edge: [],
    public: [],
    internal: [
      "invoke",
      "purge",
      "alarm",
      "jobReport",
      "jobRead",
      "jobCancel",
      "jobStep",
      "instanceAdd",
      "instanceKeys",
      "instanceParts",
      "instanceUse",
      "instanceDelete",
    ],
    debug: ["stats", "dump"],
  },
  store: {
    edge: [],
    public: [],
    internal: ["put", "list", "get", "client", "latest", "remove", "use", "release"],
    debug: [],
  },
  addresses: {
    edge: ["target"],
    public: [],
    internal: ["take", "free", "leave"],
    debug: [],
  },
  profile: {
    edge: [
      "personOf",
      "person",
      "enroll",
      "keyOf",
      "keepKeyOf",
      "also",
      "mayAdd",
      "addAlso",
      "spend",
      "devices",
      "removeDevice",
      "passkeys",
      "passkey",
      "addPasskey",
      "removePasskey",
      "openWithPasskey",
      "startLink",
      "openLink",
      "linkState",
      "answerLink",
      "hostIsEmpty",
      "hostApplications",
      "hostUsed",
      "hostUnknownApplications",
      "hostMayClaim",
      "hostClaim",
      "hostMayEnter",
      "hostEnter",
      "hostGone",
      "hostStanding",
      "hostSeen",
      "hostJoin",
      "hostMayJoin",
      "hostJoined",
      "hostInviteOf",
      "hostAct",
      "hostKeysNow",
      "hostAddOwn",
      "hostRoom",
      "keysOnce",
      "forget",
      "hostKeys",
      "hostFind",
      "hostOwners",
      "hostIdle",
    ],
    public: [],
    internal: [
      "principal",
      "alarm",
      "mayHave",
      "expectRuntime",
      "isNamed",
      "hostTrusts",
      "hostIsKept",
      "hostRuntimeOf",
      "hostMayForget",
      "hostGoing",
      "hostOwned",
      "hostForget",
      "hostApplication",
      "hostUse",
      "hostLimits",
      "hostRenameApplication",
      "hostForgetApplication",
      "reserveRuntime",
      "runtimes",
      "listRuntime",
      "unlistRuntime",
      "addresses",
      "takeAddress",
      "lendRuntime",
      "returnRuntime",
      "isLent",
      "freeAddress",
      "getSetting",
      "setSetting",
      "setNamed",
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

/** A method only the edge calls: no other cell may, whatever code it runs. */
export const isEdgeOnly = (kind: Kind, method: string) => listed(kind, "edge", method);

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

/** A runtime's one prefix (statewalker/statewalker-root#834): everything of app runtime
 * `<user>/<name>` is served under `/runtimes/<user>/<name>/` (`api/<method>`, `content`, `attach`,
 * `ws/<kind>`, `mcp`, …), on every host. */
export const runtimePrefix = (runtime: string) =>
  `/runtimes/${runtime.split("/").map(encodeURIComponent).join("/")}`;

/** The runtime a path under the prefix names, and the path's parts after it; undefined for a
 * path outside `/runtimes/<user>/<name>`. */
export function runtimeRoute(pathname: string): { name: string; rest: string[] } | undefined {
  const [, root, user, name, ...rest] = pathname.split("/");
  if (root !== "runtimes" || !user || !name) return undefined;
  return {
    name: `${decodeURIComponent(user)}/${decodeURIComponent(name)}`,
    rest: rest.map(decodeURIComponent),
  };
}

/** Where a JSON call goes: a public method of `runtime` under its prefix; the debug route
 * otherwise. Without `runtime`, the old route `/api/runtime/<method>` (an alias for one
 * release), whose body names the runtime. */
export const apiPath = (kind: Kind, method: string, runtime?: string) =>
  kind === "runtime" && isPublic(method)
    ? runtime
      ? `${runtimePrefix(runtime)}/api/${method}`
      : `/api/runtime/${method}`
    : `/debug/${kind}/${method}`;

/** The content route of a runtime: a resource's bytes (GET), or new ones (PUT). */
export const contentPath = (runtime: string, uri: string) =>
  `${runtimePrefix(runtime)}/content?uri=${encodeURIComponent(uri)}`;

/** A route of a fragment's server part (its `fetch`); `path` may have a query. */
export const fragmentPath = (runtime: string, fragment: string, path: string) =>
  `${runtimePrefix(runtime)}/fragments/${encodeURIComponent(fragment)}/${path}`;

type ConnectionKind = "runtime" | "events" | "storage";
const isConnection = (kind: string): kind is ConnectionKind =>
  kind === "runtime" || kind === "events" || kind === "storage";

/** A connection's path: `ws/<kind>` under the runtime's prefix. */
export const connectionPath = (kind: ConnectionKind, runtime: string) =>
  `${runtimePrefix(runtime)}/ws/${kind}`;

/** A connection's address under the edge: `/runtimes/<user>/<name>/ws/<kind>`, or the old
 * `/ws/<kind>/<runtime>` (an alias for one release), kind `runtime`, `events` or `storage`;
 * undefined for any other path. */
export function connectionOf(pathname: string): { kind: ConnectionKind; name: string } | undefined {
  const route = runtimeRoute(pathname);
  if (route) {
    const [ws, kind = "", ...more] = route.rest;
    if (ws !== "ws" || more.length || !isConnection(kind)) return undefined;
    return { kind, name: route.name };
  }
  const [, root, kind = "", name = ""] = pathname.split("/");
  if (root !== "ws" || !name || !isConnection(kind)) return undefined;
  return { kind, name: decodeURIComponent(name) };
}
