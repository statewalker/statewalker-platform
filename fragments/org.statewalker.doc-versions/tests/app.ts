// The versioned documents fragment's test application (statewalker/statewalker-root#863): this
// fragment and what it requires (system.files for the projects' storages, system.l10n,
// system.workbench which system.files requires), run in the Node host in one process and driven
// through the runtime's command API at the edge, as a page or an agent calls it.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { asAgent } from "@statewalker/core.app-runtime/access";
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  type Application,
  type MountDeclaration,
  newCatalog,
  withServer,
} from "@statewalker/core.kernel";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import versionsRuntime from "../src/index.js";
import { server as versionsServer } from "../src/server.js";

// the fragments' halves, built apart, paired as an application's catalog pairs them
const files = withServer(filesRuntime, filesServer);
const versions = withServer(versionsRuntime, versionsServer);

export const testApp: Application = {
  id: "org.statewalker.doc-versions.tests",
  version: "1.0.0",
  title: "Versioned documents (tests)",
  fragments: [l10n.id, workbench.id, files.id, versions.id],
};

export const catalog = newCatalog([testApp], [l10n, workbench, files, versions]);

export const RT = "alice/docs";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
  /** The failure's code (a declared one, `invalid-input`, `internal`). */
  code?: string;
  data?: unknown;
}

/** A folder of the machine for a project's files. */
export const folder = () => mkdtempSync(join(tmpdir(), "doc-versions-"));
export const put = (dir: string, path: string, bytes: Uint8Array) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), bytes);
};
export const get = (dir: string, path: string) => new Uint8Array(readFileSync(join(dir, path)));
/** A mount `p` of the folder `dir`. */
export const onDisk = (dir: string, name = "p"): MountDeclaration => ({
  name,
  files: { backend: "node", root: dir },
});

/** A data directory for the host's Durable Objects, which a test keeps across hosts, as a host's
 * disk keeps them. */
export const disk = (): string => mkdtempSync(join(tmpdir(), "doc-versions-data-"));

/** A runtime of the test application, owned by alice, with `mounts`; bob an editor, carol a
 * viewer. `extra`: fragments a test adds to the application; `data`: the host's data directory
 * (a test's `disk()` to keep its objects across hosts). */
export async function start(
  mounts: (string | MountDeclaration)[] = ["p"],
  extra: AnyFragment[] = [],
  data?: string,
) {
  const app = { ...testApp, fragments: [...testApp.fragments, ...extra.map((f) => f.id)] };
  const h = localHost(
    extra.length ? newCatalog([app], [l10n, workbench, files, versions, ...extra]) : catalog,
    data ? { data } : {},
  );
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const carol = await h.login("carol");
  // on a kept disk the runtime is there already
  const made = await h
    .api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id, mounts })
    .then(
      () => true,
      (e) => {
        if (!data) throw e;
        return false;
      },
    );
  if (made) {
    await h.api("runtime", RT, "share", "bob", "editor");
    await h.api("runtime", RT, "share", "carol", "viewer");
  }
  const call = async <T>(token: string, method: string, args: unknown[]): Promise<Reply<T>> => {
    const res = await h.fetch(
      new Request(`http://local/api/runtime/${method}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as {
      value?: T;
      error?: { code: string; message: string; data?: unknown };
    };
    // the envelope's message (statewalker/statewalker-root#1006)
    return {
      status: res.status,
      value: body.value,
      error: body.error?.message,
      code: body.error?.code,
      data: body.error?.data,
    };
  };
  /** Runs a command as `token`'s holder: its reply (status, value or error). */
  const run = <T>(token: string, command: { id: string }, args: object) =>
    call<T>(token, "run", [command.id, args]);
  /** Runs a command as `token`'s holder; its value, or throws with the error. */
  const ok = async <T>(token: string, command: { id: string }, args: object): Promise<T> => {
    const r = await run<T>(token, command, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  return { h, alice, bob, carol, agent: asAgent(alice, "assistant"), call, run, ok };
}
