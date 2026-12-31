// The Worker the tests run in, inside workerd (applications.ts): each object and each Workflow run
// is the real class of its application's own `runtimeWorker`. In the `archive` project, an application
// that has the fragment under test runs its server part from its built archive, installed from the
// host's store: loaded by the Worker Loader, in a facet, as in a deployed application.

import { DurableObject, WorkflowEntrypoint } from "cloudflare:workers";
import type { ArchiveEntry, BuiltArchive, RuntimeCell } from "@statewalker/core.host";
import { loaderForwardClass } from "@statewalker/core.host.workerd/worker";
import { applicationOf, placeOf, RESTARTED, type TestEnv } from "./applications.js";

interface Cell {
  call(method: string, args?: unknown[]): unknown;
  fetch(request: Request): Response | Promise<Response>;
  alarm(): unknown;
}
/** What the tests' objects answer. */
type TestObject = new (ctx: never, env: never) => Cell & { restart(): Promise<void> };
type ClassName = "AppRuntimeDO" | "FragmentDO" | "ProfileDO" | "ArchiveStoreDO" | "AddressesDO";

/** Has the runtime of `cell`, once created, run the fragment under test from its archive, where it
 * has it: what installing it from the store writes. */
function useArchive(cell: RuntimeCell, archive: BuiltArchive): void {
  const create = cell.create.bind(cell);
  cell.create = async (options) => {
    await create(options);
    const { id, version } = archive.manifest;
    const { hash } = (await cell.uploadArchive(archive)) as ArchiveEntry;
    if (cell.fragmentIds().includes(id)) {
      const config = cell.config;
      config.resolved = { ...config.resolved, [id]: { version, archive: hash } };
      cell.kv.put("config", config);
    }
    return cell.config;
  };
}

const objectOf = (className: ClassName): TestObject =>
  class extends DurableObject<TestEnv> {
    #cell: Cell;
    #alarms: Map<string, number>;
    #place: string;
    constructor(ctx: { id: { name?: string } }, env: TestEnv) {
      super(ctx, env);
      const { application, name } = placeOf(ctx.id.name);
      const { worker, envOf, alarms, archive } = applicationOf(application);
      this.#cell = new worker[className](ctx as never, envOf(env) as never) as Cell;
      if (archive && className === "AppRuntimeDO")
        useArchive((this.#cell as unknown as { cell: RuntimeCell }).cell, archive);
      this.#alarms = alarms;
      this.#place = `${className === "AppRuntimeDO" ? "runtime" : "fragment"}:${name}`;
    }
    call(method: string, args: unknown[] = []) {
      return this.#cell.call(method, args);
    }
    fetch(request: Request) {
      return this.#cell.fetch(request);
    }
    /** Ends the object at once, its writes kept: the next call starts it anew (host.ts `sleep`). */
    async restart() {
      const ctx = this.ctx as unknown as {
        storage: { sync(): Promise<void> };
        abort(reason: string): void;
      };
      await ctx.storage.sync();
      ctx.abort(RESTARTED);
    }
    alarm() {
      this.#alarms.delete(this.#place);
      return this.#cell.alarm();
    }
  };

export const AppRuntimeDO = objectOf("AppRuntimeDO");
export const FragmentDO = objectOf("FragmentDO");
export const ProfileDO = objectOf("ProfileDO");
export const ArchiveStoreDO = objectOf("ArchiveStoreDO");
export const AddressesDO = objectOf("AddressesDO");

export class TestWorkflow extends WorkflowEntrypoint<TestEnv> {
  run(
    event: { payload: { application: string; className: string; params: unknown } },
    step: unknown,
  ): Promise<unknown> {
    const { application, className, params } = event.payload;
    const { worker, envOf } = applicationOf(application);
    const Flow =
      className === "FragmentWorkflow" ? worker.FragmentWorkflow : worker.workflows[className];
    if (!Flow) throw new Error(`No Workflow class ${className}`);
    const flow = new Flow(this.ctx as never, envOf(this.env) as never);
    return (flow as { run(event: never, step: never): Promise<unknown> }).run(
      { ...event, payload: params } as never,
      step as never,
    );
  }
}

/** What a loaded fragment that declares the loader gets (core.host.workerd fragment-supervisor.ts). */
export const LoaderForward = loaderForwardClass();

export default { fetch: () => new Response("Not found", { status: 404 }) };
