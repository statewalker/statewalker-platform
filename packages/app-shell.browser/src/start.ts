// An application's start in the page: read the launch configuration (launch.json), boot the
// platform with the fragments' server halves where it runs them, and serve the host's relayed
// endpoints. What apps/files and apps/assistant did in their main.tsx, after apps/notes'
// (statewalker/statewalker-root#623); the page's own rendering stays the app's.
//
// The server halves, as launch.json says:
//
//   browser   CellB in this origin: a ServiceWorker and a pool of shard workers the tabs share
//             (fragment-servers.ts), started once the kernel has installed the app's fragments;
//   server    the server the page came from (CellB on Node, `wrangler dev`, `celld dev`); each
//             fragment's secrets are sent to it from this tab's vault when it takes them;
//   none      no server halves: the client halves keep their own state.
import { installedFragmentsSlot, type Kernel } from "@statewalker/kernel-legacy.core";
import type { FragmentSecrets, ProfileStore } from "@statewalker/system.profile";
import { archiveRoots, type BootOptions, boot, type Platform } from "./boot.js";
import {
  answerRelayed,
  serveOverLaunchServer,
  serveOverServiceWorker,
  takeRelaySecret,
} from "./endpoints.js";
import {
  dropFragmentsServiceWorker,
  type LaunchConfig,
  readLaunchConfig,
  recordedArchiveOf,
} from "./fragment-servers.js";
import { sendServerSecrets } from "./server-secrets.js";

/** How long a fragment's activation waits for its server half: then it fails, retryable. */
export const SERVER_HALF_TIMEOUT = 30_000;

/** `promise`, or a rejection with `message` once `ms` have passed. */
export function within<T>(ms: number, promise: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** The fragments' server halves as the launch configuration runs them. */
export interface ServerHalves {
  readonly launch: LaunchConfig;
  /**
   * Settles once requests can reach the server halves. In this origin (`browser`) it starts them,
   * once the kernel is known; a start that failed is tried again by the next caller.
   */
  ready(): Promise<void>;
  /** Settles once fragment `id`'s server half runs (in this origin: loaded into the pool). */
  ensure(id: string): Promise<void>;
  /** The boot options that run them: none under `none`. */
  readonly options: Pick<
    BootOptions,
    "servers" | "started" | "serverHalf" | "removeServerData" | "bindings"
  >;
}

/** The kernel, once boot has installed the app's fragments: the server halves start then. */
interface KernelKnown {
  readonly kernel: Kernel;
  readonly secrets: FragmentSecrets;
  readonly profile: ProfileStore;
}

/** The server halves of the app served at `base`, as `launch` runs them. */
export function serverHalves(base: URL, launch: LaunchConfig): ServerHalves {
  let kernelKnown!: (known: KernelKnown) => void;
  const kernel = new Promise<KernelKnown>((resolve) => {
    kernelKnown = resolve;
  });
  /** The kernel, from `started` on (before the client halves activate and ask `available`). */
  let bootKernel: Kernel | undefined;
  /** The current attempt to start the server halves in this origin; none after a failed one. */
  let attempt: Promise<void> | undefined;

  function ready(): Promise<void> {
    if (launch.fragments !== "browser") return Promise.resolve();
    attempt ??= kernel
      .then(async (known) => {
        const { startFragmentServers } = await import("./fragment-servers.js");
        // Each server half with its own secrets as env bindings (statewalker-root#265).
        const roots = archiveRoots(base);
        window.fragmentServers = await startFragmentServers(
          known.kernel,
          base,
          launch,
          known.secrets,
          (id, version) => roots.rootOf(id, version),
          // The pool never runs an archive the shared profile does not record (#131).
          recordedArchiveOf(known.profile),
        );
      })
      .catch((error: unknown) => {
        attempt = undefined;
        console.error("[fragments] the server halves did not start:", error);
        throw new Error(
          `the server halves did not start: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      });
    return attempt;
  }

  const ensure = (id: string): Promise<void> =>
    launch.fragments === "browser"
      ? within(
          SERVER_HALF_TIMEOUT,
          ready().then(() => window.fragmentServers?.ensure(id)),
          `${id}: its server half did not start within ${SERVER_HALF_TIMEOUT / 1000} s`,
        )
      : ready();

  if (launch.fragments === "none")
    return { launch, ready, ensure, options: {} as ServerHalves["options"] };

  const options: ServerHalves["options"] = {
    ...(launch.bindings ? { bindings: launch.bindings } : {}),
    servers: {
      base: base.href,
      // A fragment with a server aspect, while the kernel has it installed.
      available: (id: string) =>
        bootKernel?.slots.getSnapshot(installedFragmentsSlot).get(id)?.manifest.aspects.server !==
        undefined,
      ready,
      fetch: (request: Request) => fetch(request),
      // A socket to a server half (statewalker-root#532): in this origin through the router
      // ServiceWorker to the shard pool, on a server host a WebSocket to it.
      connect: (url: string, protocols?: string | string[]) => {
        if (launch.fragments === "browser") {
          const pool = window.fragmentServers;
          if (!pool) throw new Error("the server halves have not started");
          return pool.socket(url, protocols);
        }
        return new WebSocket(url, protocols);
      },
    },
    ...(launch.fragments === "browser"
      ? {
          // The server halves start once the kernel has the app's fragments, before their client
          // halves activate; each activation waiting on it reports a failure.
          started: (
            k: Kernel,
            system: { readonly secrets: FragmentSecrets; readonly profile: ProfileStore },
          ) => {
            bootKernel = k;
            kernelKnown({ kernel: k, secrets: system.secrets, profile: system.profile });
            ready().catch(() => {});
          },
          serverHalf: ensure,
          removeServerData: async (id: string) => {
            await ready();
            await window.fragmentServers?.removeData(id);
          },
        }
      : {
          started: (k: Kernel, system: { readonly secrets: FragmentSecrets }) => {
            bootKernel = k;
            // Each fragment's secrets, sent from this tab's vault to the server (#103, #111).
            if (launch.secrets)
              window.serverSecrets = sendServerSecrets(system.secrets, { base, local: () => true });
          },
          // The server the page came from deletes the server half's data (app-shell.node's
          // launch); one that cannot refuses, and the kernel keeps its record.
          removeServerData: async (id: string) => {
            const response = await fetch(
              new URL(`_launch/fragments/${encodeURIComponent(id)}/data/remove`, base),
              { method: "POST", headers: { "content-type": "application/json" }, body: "{}" },
            );
            if (!response.ok)
              throw new Error(
                `${id}: this host did not remove its data (${response.status} ${await response.text()})`,
              );
          },
        }),
  };
  return { launch, ready, ensure, options };
}

export interface StartOptions
  extends Omit<BootOptions, "base" | "servers" | "serverHalf" | "removeServerData"> {
  /** The app's base URL: the page's folder by default. */
  readonly base?: URL;
  /**
   * More boot options, given the server halves: what depends on them (apps/assistant's model
   * proxy, which makes sure its server half runs before each call).
   */
  readonly withServers?: (halves: ServerHalves) => Partial<BootOptions>;
  /**
   * Whether this page answers the HTTP and MCP endpoints the host relays to it
   * (statewalker-root#260, endpoints.ts). Default true.
   */
  readonly endpoints?: boolean;
}

export interface Started {
  readonly base: URL;
  readonly platform: Platform;
  readonly servers: ServerHalves;
}

/**
 * Starts the app in this page: launch.json read (`window.launch`), the platform booted
 * (`window.platform`) with the server halves where the launch configuration runs them, and the
 * relayed endpoints served. Never settles when a `browser` launch's ServiceWorker left in this
 * origin has to go first: the page loads again.
 */
export async function startApp(options: StartOptions): Promise<Started> {
  const { base = new URL(".", document.baseURI), withServers, endpoints = true } = options;
  const launch = await readLaunchConfig(base);
  window.launch = launch;
  // A server launch's relay secret, out of the URL before the app reads its own state there
  // (statewalker/statewalker-platform#114). A tab without it answers no relayed request.
  const relaySecret = launch.fragments === "server" ? takeRelaySecret() : undefined;
  // A `browser` launch's ServiceWorker left in this origin would answer `/fragments/…` in its place.
  if (launch.fragments !== "browser" && (await dropFragmentsServiceWorker(base))) {
    location.reload();
    await new Promise<never>(() => {});
  }
  const servers = serverHalves(base, launch);
  const own = withServers?.(servers) ?? {};
  const started = [servers.options.started, own.started, options.started];
  const platform = await boot({
    ...options,
    ...servers.options,
    ...own,
    base,
    started: (kernel, system) => {
      for (const call of started) call?.(kernel, system);
    },
  });
  window.platform = platform;
  // The HTTP and MCP endpoints the host relays to this page (statewalker-root#260): the fragment
  // index, `http`-exposed commands and MCP, answered from the bus as the caller's capability allows.
  if (endpoints) {
    const answer = answerRelayed(platform.endpoints, base, launch.peerId);
    if (launch.fragments === "browser") window.endpointsServed = serveOverServiceWorker(answer);
    else if (launch.fragments === "server" && relaySecret)
      window.endpointsServed = serveOverLaunchServer(base, answer, relaySecret);
  }
  return { base, platform, servers };
}
