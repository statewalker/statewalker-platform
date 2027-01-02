// The fragment's test application: this fragment and what it requires, in the Node host in one
// process, driven through its commands. Storages: `a` and `b` (in memory of the host), and `disk`,
// a folder of this computer, changed from outside too.

import { localHost } from "@statewalker/core.host.node";
import "@statewalker/core.host.node/backends";
import {
  type AnyFragment,
  type Application,
  command,
  defineFragment,
  type MountDeclaration,
  newCatalog,
  provide,
  withServer,
} from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import compare from "@statewalker/fragment.compare";
import explorer from "@statewalker/system.explorer";
import filesRuntime from "@statewalker/system.files";
import {
  FileDeletes,
  type FileDeletesApi,
  ReadFile,
  StorageTypes,
  WriteFile,
} from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import runtimeHalf from "../src/index.js";
import { server } from "../src/server.js";

const files = withServer(filesRuntime, filesServer);
const sync = withServer(runtimeHalf, server, { version: "0.0.0" });
/** What the question before a delete says of the other folder. */
export const Also = declare("test.also").command("also", {
  title: "Also deleted",
  input: { uris: s.array(s.string()) },
  output: s.object({ uris: s.array(s.string()) }),
  access: "read",
});
const also = defineFragment({
  id: "test.also",
  contributes: [
    command(Also, async ({ workspace, caller }, { uris }) => {
      const [source] = workspace.registry.match(workspace, FileDeletes.id);
      const api = source?.create(workspace) as FileDeletesApi;
      return { uris: [...(await api.also(uris, caller ? { caller } : {}))] };
    }),
  ],
});
/** A storage that nobody writes in, as a deployment is. */
const frozen = defineFragment({
  id: "test.frozen",
  contributes: [
    provide(StorageTypes, {
      level: "workspace",
      create: () => ({
        ...{ id: "frozen", title: "Frozen", icon: "lock", backend: "memory", readOnly: true },
        parameters: [],
        toSpec: () => ({ backend: "memory", type: "frozen" }),
        fromSpec: () => ({}),
        describe: () => "",
      }),
    }),
  ],
});
const FRAGMENTS: AnyFragment[] = [l10n, workbench, files, explorer, compare, sync, also, frozen];
/** Any application with files and an explorer, which does not list this fragment. */
export const without: Application = {
  id: "org.statewalker.folder-sync.tests.without",
  version: "1.0.0",
  title: "An application of its own (tests)",
  fragments: FRAGMENTS.filter((f) => f !== sync).map((f) => f.id),
};
const application: Application = {
  id: "org.statewalker.folder-sync.tests",
  version: "1.0.0",
  title: "Folder synchronization (tests)",
  fragments: FRAGMENTS.map((f) => f.id),
};
const RT = "alice/sync";

/** A runtime owned by alice; bob is an editor, carol a viewer. */
export async function start(
  mounts: (string | MountDeclaration)[] = ["a", "b"],
  { data, app = application }: { data?: string; app?: Application } = {},
) {
  const catalog = newCatalog([application, without], FRAGMENTS);
  let h = localHost(catalog, data ? { data } : {});
  await h.login("alice");
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: app.id,
    mounts,
  });
  await h.api("runtime", RT, "share", "bob", "editor");
  await h.api("runtime", RT, "share", "carol", "viewer");
  const runAs = async <O>(
    user: string,
    command: { id: string; $output?: O },
    args: object = {},
    // biome-ignore lint/suspicious/noExplicitAny: a command's answer, read as the test knows it
  ): Promise<any> => {
    const res = await h.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${await h.login(user)}` },
        body: JSON.stringify({ name: RT, args: [command.id, args] }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: { message: string } };
    if (body.error) throw new Error(body.error.message);
    return body.value;
  };
  const run = (command: { id: string }, args: object = {}) => runAs("alice", command, args);
  return {
    get h() {
      return h;
    },
    /** Stops the host and starts another over its disk. */
    async restart() {
      await h.close();
      h = localHost(catalog, { data: data as string });
    },
    runAs,
    run,
    call: (method: string, ...args: unknown[]) => h.api("runtime", RT, method, ...args),
    write: (uri: string, text: string, user = "alice") => runAs(user, WriteFile, { uri, text }),
    /** A file's text, or undefined when it is not there. */
    read: async (uri: string): Promise<string | undefined> => {
      try {
        return (await run(ReadFile, { uri })).text;
      } catch {
        return undefined;
      }
    },
  };
}
export type App = Awaited<ReturnType<typeof start>>;

/** Waits until `check` gives something (polling), or fails after `ms`. */
export async function until<T>(check: () => Promise<T | undefined | false>, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 40));
  }
}
