// A fragment's test application (statewalker-platform#338): a minimal application of the given
// fragments only (the fragment under test and those it requires), in an app runtime of the
// in-process host, driven through the runtime's command API as every caller drives it: through
// the edge, signed in as the runtime's owner (or another user it is shared with). A
// fragment's own tests use it to test it through its commands, red/green, without any
// application of apps/.

import { readFileSync } from "node:fs";
import {
  type AnyFragment,
  type Application,
  failureOf,
  type HostBindings,
  newCatalog,
  withServer,
} from "@statewalker/core.sdk";
import { localHost } from "./local-host.js";

type Entry = string | { source?: string; import?: string; default?: string };

/**
 * A fragment package's halves, paired by its entries (prototype P1, H5 and H8): its runtime half
 * (`.`, the default export) and its server part (`./server`, the export `server`), each a module
 * of its own, and its version from its `package.json`. `dir`: the package's folder (a `file:`
 * URL, `new URL("..", import.meta.url)` from its tests). The sources are imported (`source`
 * condition) when the package declares them, as its tests run them; else the built files.
 */
export async function fragmentPackage(dir: URL): Promise<AnyFragment> {
  const pkg = JSON.parse(readFileSync(new URL("package.json", dir), "utf8")) as {
    version?: string;
    exports?: Record<string, Entry>;
  };
  const fileOf = (entry: Entry | undefined) =>
    typeof entry === "string" ? entry : (entry?.source ?? entry?.import ?? entry?.default);
  const load = async (name: string) => {
    const file = fileOf(pkg.exports?.[name]);
    return file ? ((await import(new URL(file, dir).href)) as Record<string, unknown>) : undefined;
  };
  const runtime = (await load("."))?.default as AnyFragment | undefined;
  if (!runtime) throw new Error(`fragmentPackage: ${dir.href} has no default export at "."`);
  const server = (await load("./server"))?.server as AnyFragment["server"];
  return withServer(runtime, server, { version: pkg.version });
}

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
  /** The folder of its shipped files (core.sdk shipped.ts), each fragment's under its id. */
  shipped?: string;
}

/** An app runtime of a minimal application of `fragments` (sidecars among them are loaded with
 * their fragments, not listed in the application). */
export async function testApplication(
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
  const host = localHost(newCatalog([application], [...fragments, ...(options.offered ?? [])]), {
    debug: true,
    ...(options.bindings ? { bindings: options.bindings } : {}),
    ...(options.shipped ? { shipped: options.shipped } : {}),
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
  await call("create", { id: runtime, owner, application: application.id });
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
    /** A subscriber connection to the runtime's view hub (core.host/testing's Subscriber),
     * as `user` (the owner by default): a member's own views and dialogs come on it. */
    connect: async (user = owner) => host.connectWith(await host.login(user), runtime),
    /** Every object goes to sleep; the next call wakes it from its storage. */
    sleep: () => host.sleep(),
  };
}
