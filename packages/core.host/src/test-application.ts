// A fragment's test application (statewalker-platform#338), whatever host runs it: a minimal
// application of the given fragments only (the fragment under test and those it requires), in an app
// runtime driven through the runtime's command API as every caller drives it: through the edge,
// signed in as the runtime's owner (or another user it is shared with). core.host.node's `./testing`
// binds it to the in-process host; the devkit's Vitest preset, to the Worker inside workerd.

import {
  type AnyFragment,
  type Application,
  type Catalog,
  failureOf,
  type HostBindings,
  newCatalog,
} from "@statewalker/core.sdk";
import type { Port } from "./page-protocol.js";

export interface TestApplicationOptions {
  /** The runtime's owner (default `test`): the user the calls run as. */
  owner?: string;
  /** Application-level setting defaults, "<fragment-id>/<key>" -> value. */
  settings?: Record<string, unknown>;
  /** Fragments the catalog offers to add while the runtime runs, not in the application. */
  offered?: AnyFragment[];
  /** The application's rewording of the chrome's texts (`Application.messages`). */
  messages?: Application["messages"];
  /** The host's bindings for the fragments that declare them (a Worker Loader); none by default. */
  bindings?: HostBindings;
  /** The host's variables (`PUBLIC_ORIGIN`). */
  env?: Record<string, string>;
  /** The folder of its shipped files (core.sdk shipped.ts), each fragment's under its id. */
  shipped?: string;
  /** Where the host keeps its objects (a directory, on Node), in memory by default: an application
   * started over it later finds them. */
  data?: string;
  /** Its app runtime is in `data` already. */
  again?: boolean;
  /** Runs every fragment as it was imported, even where the host would load the one under test from
   * its built archive (the devkit's Vitest preset, project `archive`). */
  compiled?: boolean;
}

/** What `testApplicationOn` needs of a host. */
export interface TestHost {
  login(user: string): Promise<string>;
  fetch(request: Request): Promise<Response>;
  connectWith(token: string, runtime: string): Promise<Port>;
  sleep(): unknown;
  close(): Promise<void>;
}

/** What a test application asks of the host it starts on. */
export interface TestHostOptions {
  debug: boolean;
  env?: Record<string, string>;
  bindings?: HostBindings;
  shipped?: string;
  data?: string;
  compiled?: boolean;
}

/** An app runtime of a minimal application of `fragments` (sidecars among them are loaded with
 * their fragments, not listed in the application), on the host `start` starts for its catalog. */
export async function testApplicationOn<H extends TestHost>(
  start: (catalog: Catalog, options: TestHostOptions) => H,
  fragments: AnyFragment[],
  options: TestApplicationOptions = {},
) {
  const owner = options.owner ?? "test";
  const application: Application = {
    id: "test.application",
    version: "0.0.0",
    title: "Test application",
    fragments: fragments.filter((f) => !f.sidecarOf).map((f) => f.id),
    ...(options.settings ? { settings: options.settings } : {}),
    ...(options.messages ? { messages: options.messages } : {}),
  };
  const host = start(newCatalog([application], [...fragments, ...(options.offered ?? [])]), {
    debug: true,
    ...(options.bindings ? { bindings: options.bindings } : {}),
    ...(options.env ? { env: options.env } : {}),
    ...(options.shipped ? { shipped: options.shipped } : {}),
    ...(options.data ? { data: options.data } : {}),
    ...(options.compiled ? { compiled: true } : {}),
  });
  const runtime = `${owner}/test`;
  /** A runtime method through the edge, as `user` (signed in by the development issuer). A
   * failure throws a `CommandFailure` with its `code`, `data` and HTTP `status`. */
  const callAs = async (user: string, method: string, ...args: unknown[]) => {
    const token = await host.login(user);
    const res = await host.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: runtime, args }),
      }),
    );
    // biome-ignore lint/suspicious/noExplicitAny: answers are JSON
    const body = (await res.json()) as { value?: any; error?: unknown };
    if (res.status !== 200 || body.error)
      throw failureOf(body, res.status, method === "run" ? String(args[0]) : method);
    return body.value;
  };
  const call = (method: string, ...args: unknown[]) => callAs(owner, method, ...args);
  if (!options.again) await call("create", { id: runtime, owner, application: application.id });
  const runAs = (user: string, command: { id: string } | string, args: object = {}) =>
    callAs(user, "run", typeof command === "string" ? command : command.id, args);
  return {
    host,
    runtime,
    application,
    /** A runtime method (`describe`, `install`, `tools`, `share`, …), as the owner. */
    call,
    /** A runtime method as another user (share the runtime with them first). */
    callAs,
    /** Runs a command, by its token or its id, as the owner. */
    run: (command: { id: string } | string, args: object = {}) => runAs(owner, command, args),
    /** Runs a command as another user. */
    runAs,
    /** A subscriber connection to the runtime's view hub (subscriber.ts `Subscriber`),
     * as `user` (the owner by default): a member's own views and dialogs come on it. */
    connect: async (user = owner) => host.connectWith(await host.login(user), runtime),
    /** Every object goes to sleep; the next call wakes it from its storage. */
    sleep: () => host.sleep() as ReturnType<H["sleep"]>,
  };
}
