// `@statewalker/core.host.node` for tests that run inside workerd (index.ts aliases it): `localHost`
// with the in-process host's API, over the platform's Worker (applications.ts) instead of CellB.
// What a test sees is what workerd does: real Durable Objects and storage, RPC between them,
// WebSockets, and objects that are evicted.

import { evictDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { env as bindings } from "cloudflare:workers";
import { ARCHIVED } from "virtual:statewalker/archive";
import {
  type ArchiveEntry,
  type BuiltArchive,
  connectionPath,
  type Env,
  type Port,
  socketPort,
} from "@statewalker/core.host";
import type { Catalog, HostBindings } from "@statewalker/core.sdk";
import { hex } from "@statewalker/core.sdk/access/tokens";
import { archiveFile } from "@statewalker/core.sdk/archive";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { afterAll } from "vitest";
import {
  addApplication,
  applicationOf,
  hasApplication,
  nameIn,
  RESTARTED,
  type TestEnv,
} from "./applications.js";
import { shippedIn } from "./shipped.js";

type Kind = "runtime" | "fragment" | "profile" | "store" | "addresses";
export type ConnectionKind = Parameters<typeof connectionPath>[0];
type Stub = {
  call(method: string, args: unknown[]): Promise<unknown>;
  restart(): Promise<void>;
};

const BINDINGS = {
  runtime: "RUNTIME",
  fragment: "FRAGMENT",
  profile: "PROFILE",
  store: "STORE",
  addresses: "ADDRESSES",
} as const;
const base = bindings as unknown as TestEnv;
let count = 0;

/** The last sleep each host was asked for. The Worker waits for them before it closes: an object
 * ended meanwhile starts anew for the next call, and the import of its class would be cut short. */
const sleeps = new Map<string, Promise<void>>();
afterAll(async () => {
  await Promise.all(sleeps.values());
});

/** The Worker's classes, imported once. Cloudflare's plugin imports their module again at every call
 * of an object, and Vitest asks its main thread for the module's address each time: an object that
 * still works after the last test then fails the run ("Closing rpc while "resolve" was pending"). */
const { moduleRunner } = (
  globalThis as unknown as {
    __vitest_mocker__: { moduleRunner: { import(id: string): Promise<unknown> } };
  }
).__vitest_mocker__;
const MAIN = /\/vitest\/workerd\/main\.[jt]s$/;
const imported = moduleRunner.import.bind(moduleRunner);
let main: unknown;
moduleRunner.import = async (id) => {
  if (!MAIN.test(id)) return await imported(id);
  main ??= await imported(id);
  return main;
};

/** The archive of the fragment under test as another version of it: the same server part under
 * another hash, so that going from one to the other loads other code and restarts its facet. */
async function otherVersion({ manifest, files }: BuiltArchive): Promise<BuiltArchive> {
  const server = manifest.files.find((f) => f.role === "server");
  if (!server) return { manifest, files };
  const code = `${files[server.file]}\n// the version before\n`;
  const { imports, optional = [] } = server;
  const other = await archiveFile("server", { code, imports, optional });
  return {
    manifest: { ...manifest, files: manifest.files.map((f) => (f === server ? other : f)) },
    files: { ...files, [other.file]: code },
  };
}

export function localHost(
  catalog: Catalog,
  {
    debug = false,
    data,
    env: extra = {},
    bindings: given = {},
    shipped,
    compiled = false,
  }: {
    debug?: boolean;
    data?: string;
    env?: Record<string, string>;
    bindings?: HostBindings;
    shipped?: string;
    /** Runs every fragment as it was imported, in the `archive` project too. */
    compiled?: boolean;
  } = {},
) {
  const keys = generateKeypair();
  // a host started again over the same `data` finds the objects it left there
  const id = data ? `data:${data}` : `app-${++count}`;
  const vars = {
    ...(debug ? { DEBUG_API: "1" } : {}),
    AUTH_PUBLIC_KEY: hex(keys.publicKey),
    AUTH_SECRET_KEY: hex(keys.secretKey),
    AUTH_DEV: "1",
    ...extra,
    ...(given.loader ? { LOADER: given.loader } : {}),
    ...(shipped ? { SHIPPED: shippedIn(shipped) } : {}),
  };
  const again = hasApplication(id);
  const reached = again ? [...applicationOf(id).reached] : [];
  const archive = compiled ? undefined : ARCHIVED?.archive;
  const application = addApplication(id, catalog, vars, archive);
  const env = application.envOf(base);
  const sockets = new Set<WebSocket>();
  let closed = false;
  /** The last sleep asked for: what comes after it waits for it, so `sleep()` needs no `await`,
   * as on Node. */
  let sleeping: Promise<void> = Promise.resolve();
  /** With its objects kept (`data`), the first start runs another version of the archive, which
   * the next start upgrades. */
  const versions = async () => {
    if (!archive || !data) return;
    if (!again) {
      application.archive = await otherVersion(archive);
      return;
    }
    const names = reached.flatMap((at) => (at.startsWith("RUNTIME|") ? [at.slice(8)] : []));
    for (const name of names) {
      const { hash } = (await stubOf("runtime", name).call("uploadArchive", [
        archive,
      ])) as ArchiveEntry;
      await stubOf("runtime", name).call("upgradeFragment", [archive.manifest.id, hash]);
    }
  };
  let started: Promise<void> | undefined;
  const ready = async () => {
    started ??= versions();
    await started;
    await sleeping;
    if (closed) throw new Error("The host is closed");
  };
  const stubOf = (kind: Kind, name: string) =>
    (env[BINDINGS[kind]] as unknown as { getByName(name: string): Stub }).getByName(name);
  const answer = async (request: Request): Promise<Response> => {
    await ready();
    return application.worker.default.fetch(request, env);
  };
  const login = async (user: string): Promise<string> => {
    const res = await answer(
      new Request("http://local/auth/dev-login", {
        method: "POST",
        body: JSON.stringify({ user }),
      }),
    );
    return ((await res.json()) as { token: string }).token;
  };
  const connectWith = async (
    token: string,
    name: string,
    kind: ConnectionKind = "runtime",
  ): Promise<Port> => {
    const res = (await answer(
      new Request(`http://local${connectionPath(kind, name)}`, {
        headers: { Upgrade: "websocket", authorization: `Bearer ${token}` },
      }),
    )) as Response & { webSocket?: WebSocket & { accept(): void } };
    if (!res.webSocket) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw Object.assign(new Error(body.error?.message ?? `no WebSocket: ${res.status}`), {
        status: res.status,
      });
    }
    res.webSocket.accept();
    sockets.add(res.webSocket);
    return socketPort(res.webSocket) as Port;
  };
  const evict = async () => {
    for (const ws of sockets) ws.close();
    sockets.clear();
    for (const at of application.reached) {
      const [binding, ...name] = at.split("|") as [(typeof BINDINGS)[Kind], ...string[]];
      const stub = base[binding].getByName(nameIn(id, name.join("|"))) as Stub;
      // The facet of an installed server part keeps a stub of its object past each call
      // (core.host.workerd facet.ts), so workerd never finds that object idle: it is ended instead.
      if (binding === "FRAGMENT" && archive && name.join("|").includes(`/${archive.manifest.id}`)) {
        await stub.restart().catch((e: Error) => {
          if (!e.message.includes(RESTARTED)) throw e;
        });
        continue;
      }
      // one that is not awake is already asleep
      await evictDurableObject(stub as never, { webSockets: "close" }).catch((e: Error) => {
        if (!/not (currently )?running/i.test(e.message)) throw e;
      });
    }
  };
  const sleep = () => {
    sleeping = sleeping.then(evict);
    sleeps.set(id, sleeping);
    return sleeping;
  };
  return {
    env,
    ready: Promise.resolve(),
    async api(kind: Kind, name: string, method: string, ...args: unknown[]) {
      await ready();
      return stubOf(kind, name).call(method, args);
    },
    fetch: answer,
    login,
    connectWith,
    /** A subscriber connection as the runtime's owner (the first part of its name). */
    connect: async (name: string, kind?: ConnectionKind) =>
      connectWith(await login(name.split("/")[0] ?? ""), name, kind),
    alarms: () => Object.fromEntries(application.alarms),
    async runAlarms(now = Date.now()) {
      await ready();
      for (const [at, when] of [...application.alarms]) {
        if (when > now) continue;
        const [kind, ...name] = at.split(":") as [Kind, ...string[]];
        await runDurableObjectAlarm(stubOf(kind, name.join(":")) as never);
      }
    },
    disk(): never {
      throw new Error("An object's storage is not read from outside in workerd's tests");
    },
    sleep,
    async close() {
      if (closed) return;
      await sleep();
      closed = true;
    },
  };
}
export type { Env };
