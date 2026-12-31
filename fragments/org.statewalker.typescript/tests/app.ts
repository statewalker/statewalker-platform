// The TypeScript fragment's test application: a minimal application of this fragment and what it
// requires (system.files for the projects' files and the change stream, system.l10n, and
// system.workbench, which system.files requires), on the Node host in one process, driven through
// the runtime's command API at the edge, as a page or an agent calls it. `alice` owns the runtime
// (mount `notes`), `bob` is a viewer, `agent` is alice's token narrowed for an agent. TypeScript's
// libraries come from Node (`./node`).

import "@statewalker/core.host.node/backends";
import { localHost } from "@statewalker/core.host.node";
import {
  type AnyFragment,
  type Application,
  defineFragment,
  newCatalog,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import filesRuntime from "@statewalker/system.files";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { ModuleTypes } from "../src/api.js";
import typescriptRuntime from "../src/index.js";
import { useTypeScriptLibs } from "../src/libs.js";
import { nodeLibs } from "../src/node.js";
import { server as typescriptServer } from "../src/server.js";

// the fragments built in halves (a runtime half, a `./server` entry), paired
const files = withServer(filesRuntime, filesServer);
const typescript = withServer(typescriptRuntime, typescriptServer);

useTypeScriptLibs(nodeLibs);

/** A fragment that tells the types of a module of the platform. */
const given = defineFragment({
  id: "test.given",
  contributes: [
    provide(ModuleTypes, {
      level: "workspace",
      create: () => ({
        package: "@acme/given",
        files: () => ({
          "package.json": JSON.stringify({
            name: "@acme/given",
            exports: { "./api": { types: "./api.d.ts" } },
          }),
          "api.d.ts": "export interface Given { answer: number }\n",
        }),
      }),
    }),
  ],
});

export const typescriptTestApp: Application = {
  id: "org.statewalker.typescript.tests",
  version: "1.0.0",
  title: "TypeScript (tests)",
  fragments: [l10n.id, workbench.id, files.id, typescript.id, given.id],
};
export const fragments: AnyFragment[] = [l10n, workbench, files, typescript, given];

export const RT = "alice/ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;

export interface Reply<T> {
  status: number;
  value?: T;
  error?: string;
  /** The failure's code (`invalid-input`, a declared one, `internal`). */
  code?: string;
}

/** A runtime of the test application, owned by alice, with the mount `notes`; `bob` a viewer. */
export async function start(mounts: (string | object)[] = ["notes"]) {
  const h = localHost(newCatalog([typescriptTestApp], fragments));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  const mallory = await h.login("mallory");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: typescriptTestApp.id,
    mounts,
  });
  await h.api("runtime", RT, "share", "bob", "viewer");
  const call = async <T = Json>(token: string, method: string, args: unknown[]) => {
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
      ...body,
      ...(body.error ? { error: body.error.message, code: body.error.code } : {}),
    } as Reply<T>;
  };
  /** Runs a command as `token`'s holder: its reply (status, value or error). */
  const run = <T = Json>(token: string, command: { id: string }, args: object = {}) =>
    call<T>(token, "run", [command.id, args]);
  /** Runs a command as `token`'s holder; its value, or throws with the error. */
  const ok = async <T = Json>(token: string, command: { id: string }, args: object = {}) => {
    const r = await run<T>(token, command, args);
    if (r.status !== 200) throw new Error(`${command.id}: ${r.status} ${r.error}`);
    return r.value as T;
  };
  /** Path rules over the runtime, as its owner. */
  const rules = (list: object[]) => h.api("runtime", RT, "setRules", list);
  return { h, alice, bob, mallory, agent: asAgent(alice, "assistant"), run, ok, rules };
}
