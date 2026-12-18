// The versioned documents fragment's test application (statewalker/statewalker-root#863): this
// fragment and what it requires (system.files for the projects' storages, system.l10n,
// system.workbench which system.files requires), run in the Node host in one process and driven
// through the runtime's command API at the edge, as a page or an agent calls it.

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { asAgent } from "@statewalker/core.access";
import type { DoSqlStorage } from "@statewalker/db-sqlite-do";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  type Application,
  type MountDeclaration,
  newCatalog,
} from "@statewalker/core.kernel";
import files from "@statewalker/system.files";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import versions from "../src/index.js";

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

/** Durable Object storages a test keeps across hosts, as a host's disk keeps them. */
export function disk(): (key: string) => DoSqlStorage {
  const kept = new Map<string, DoSqlStorage>();
  return (key) => {
    const s = kept.get(key) ?? newFakeDoStorage();
    kept.set(key, s);
    return s;
  };
}

/** A runtime of the test application, owned by alice, with `mounts`; bob an editor, carol a
 * viewer. `extra`: fragments a test adds to the application; `storage`: the host's storages
 * (a test's `disk()` to keep them across hosts). */
export async function start(
  mounts: (string | MountDeclaration)[] = ["p"],
  extra: AnyFragment[] = [],
  storage?: (key: string) => DoSqlStorage,
) {
  const app = { ...testApp, fragments: [...testApp.fragments, ...extra.map((f) => f.id)] };
  const h = localHost(
    extra.length ? newCatalog([app], [l10n, workbench, files, versions, ...extra]) : catalog,
    storage ? { storage } : {},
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
        if (!storage) throw e;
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
    const body = (await res.json()) as { value?: T; error?: string };
    return { status: res.status, ...body };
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
