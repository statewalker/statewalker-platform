// The previewer's test application (statewalker/statewalker-root#859): this fragment, a builder
// whose output it previews (org.statewalker.build-modules, run by org.statewalker.build) and what
// they require (system.files, system.l10n, system.workbench), run in the Node host in one process
// and driven through the runtime's command API at the edge, as a page or an agent calls it. It
// declares the hosting need the builders bring: a cross-origin isolated page.

import { asAgent } from "@statewalker/core.access";
import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  type Application,
  type MountDeclaration,
  newCatalog,
} from "@statewalker/core.kernel";
import build from "@statewalker/fragment.build";
import modules from "@statewalker/fragment.build-modules";
import files from "@statewalker/system.files";
import { WriteFile } from "@statewalker/system.files/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import preview from "../src/index.js";

export const previewTestApp: Application = {
  id: "org.statewalker.preview.tests",
  version: "1.0.0",
  title: "Preview (tests)",
  fragments: [l10n.id, workbench.id, files.id, build.id, modules.id, preview.id],
  hosting: { crossOriginIsolated: true },
};

export const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, build, modules, preview];
export const RT = "alice/preview";

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
}

/** A runtime of the test application, owned by alice, with `mounts`; `bob` an editor. `extra`:
 * fragments a test adds (a builder of its own). */
export async function start(
  mounts: (string | MountDeclaration)[] = ["w"],
  extra: AnyFragment[] = [],
) {
  const app = {
    ...previewTestApp,
    fragments: [...previewTestApp.fragments, ...extra.map((f) => f.id)],
  };
  const h = localHost(newCatalog([app], [...FRAGMENTS, ...extra]));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const carol = await h.login("carol");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id, mounts });
  await h.api("runtime", RT, "share", "bob", "editor");
  await h.api("runtime", RT, "share", "carol", "viewer");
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
  const run = <T>(token: string, command: { id: string }, args: object) =>
    call<T>(token, "run", [command.id, args]);
  const ok = async <T>(token: string, command: { id: string }, args: object): Promise<T> => {
    const r = await run<T>(token, command, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  /** Writes a file as `token`'s holder (the files fragment's command: the change stream hears). */
  const write = (token: string, uri: string, text: string) => ok(token, WriteFile, { uri, text });
  return { h, alice, bob, carol, agent: asAgent(alice, "assistant"), call, run, ok, write };
}

/** Waits until `check` holds (polling), or fails after `ms`. */
export async function until<T>(check: () => Promise<T | undefined | false>, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 25));
  }
}
