// The files fragment's test application (statewalker-root#857): only system.files and what it
// requires (the runtime brings system.l10n and system.workbench), on the in-process Node host,
// driven through the runtime's command API (`run`), as the owner or as a member's token.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerFilesBackend } from "@statewalker/core.app-runtime";
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import {
  type AnyFragment,
  type Application,
  type CommandToken,
  type DeclaredProject,
  type MountDeclaration,
  newCatalog,
} from "@statewalker/core.kernel";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

export const RT = "alice/files";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const files = await fragmentPackage(new URL("..", import.meta.url));

// A directory with no watcher on any host: what a storage without one (S3, workerd's) looks like
// to the files fragment, which then scans it.
registerFilesBackend("unwatched", ({ root }) => new NodeFilesApi({ rootDir: root as string }));

/** A fresh directory of the machine. */
export const tempDir = (prefix = "files-") => mkdtempSync(join(tmpdir(), prefix));

export async function testRuntime(
  o: {
    mounts?: (string | MountDeclaration)[];
    /** Projects the runtime configuration declares. */
    projects?: DeclaredProject[];
    settings?: Record<string, unknown>;
    /** Fragments the application includes, besides system.files. */
    fragments?: AnyFragment[];
    /** Fragments only the catalog has (to install, or to propose). */
    extra?: AnyFragment[];
  } = {},
) {
  const app: Application = {
    id: "test.system-files",
    version: "1.0.0",
    fragments: [files.id, ...(o.fragments ?? []).map((f) => f.id)],
    settings: { "system.files/scan-interval": 30, ...o.settings },
  };
  const catalog = newCatalog(
    [app],
    [files, l10n, workbench, ...(o.fragments ?? []), ...(o.extra ?? [])],
  );
  const h = localHost(catalog);
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts: o.mounts ?? ["notes"],
    projects: o.projects ?? [],
  });
  const run = <A, R>(token: CommandToken<A, R>, args: A, caller?: string) =>
    h.api("runtime", RT, "run", token.id, args, caller) as Promise<R>;
  /** A command through the edge, as a member's request is served (the runtime's entry checks):
   * its status and value. */
  const request = async <A, R>(token: CommandToken<A, R>, args: A, bearer: string) => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}` },
        body: JSON.stringify({ name: RT, args: [token.id, args] }),
      }),
    );
    return { status: res.status, value: ((await res.json()) as { value?: R }).value };
  };
  return {
    h,
    run,
    request,
    api: (method: string, ...args: unknown[]) => h.api("runtime", RT, method, ...args),
  };
}

/** Reads until `ok` holds (or `ms` pass), then answers the last value read. */
export async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v) || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
}
