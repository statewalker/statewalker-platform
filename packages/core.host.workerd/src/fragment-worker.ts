// A fragment's own Worker on Cloudflare (statewalker/statewalker-root#742; cloudflare.ts):
// its instances, one FragmentDO per (app runtime, fragment), and the entrypoint the app runtime's
// Worker calls through its service binding. The build writes one entry module per fragment with a
// server half (an application's scripts/build.ts `buildCloudflare`):
//
//   import fragment from "…/fragments/<folder>/index.ts";
//   export const { FragmentDO, FragmentEntrypoint } = fragmentWorker(fragment);
//
// The entrypoint reaches only instances of its own fragment: a name that is not
// "<app runtime>/<this fragment's id>" is refused, and `invoke` always runs this fragment's
// methods, whatever id the caller sent. The instance answers only the methods of the fragment kind
// (core.app-runtime rpc.ts `dispatch`), as on every host.

import { DurableObject, WorkerEntrypoint, WorkflowEntrypoint } from "cloudflare:workers";
import type { CellNamespace } from "@statewalker/core.app-runtime";
import {
  dispatch,
  FragmentCell,
  type FragmentWorkflowClass,
  fragmentWorkflowClasses,
  type MethodOf,
  workflowBindings,
} from "@statewalker/core.app-runtime";
import {
  type AnyFragment,
  instanceOf,
  newCatalog,
  objectBindings,
  type WorkerLoader,
} from "@statewalker/core.kernel";
import { type FragmentService, type RuntimeService, runtimeOf } from "./cloudflare.js";
import type { DurableObjectClass } from "./worker.js";

interface FragmentEnv {
  INSTANCE: CellNamespace<FragmentCell, MethodOf<"fragment">>;
  /** Its Worker Loader, bound when the fragment declares it (cloudflare.ts `cloudflareConfig`). */
  LOADER?: WorkerLoader;
  /** The binding back to the app runtime's Worker (cloudflare.ts `cloudflareConfig`, #428). */
  RUNTIME_SERVICE?: RuntimeService;
}

type Runtimes = NonNullable<ConstructorParameters<typeof FragmentCell>[2]>;

/** The app runtimes as the instance asks them (its access checks, its events): over the binding
 * back to the runtime's Worker; none without it, and the instance's checks then answer no
 * access for a caller (fragment-cell.ts). */
const runtimesOver = (service: RuntimeService | undefined): Runtimes | undefined =>
  service && {
    getByName: (name) =>
      ({
        call: (method: string, args: unknown[]) => service.call(name, method, args),
        fetch: async () => new Response("Not found", { status: 404 }),
      }) as unknown as ReturnType<Runtimes["getByName"]>,
  };

/** What `fragmentWorker` returns: the fragment's Durable Object class (one instance per app
 * runtime, named "<app runtime>/<fragment id>") and its named entrypoint. */
export interface FragmentWorker {
  FragmentDO: DurableObjectClass;
  FragmentEntrypoint: new (ctx: never, env: never) => FragmentService;
  /** Its Workflows' entrypoint classes, by name (statewalker/statewalker-root#879): the generated
   * entry exports each under its name. */
  workflows: Record<string, FragmentWorkflowClass>;
}

export function fragmentWorker(fragment: AnyFragment): FragmentWorker {
  const catalog = newCatalog([], [fragment]);

  class FragmentDO extends DurableObject<FragmentEnv> {
    cell = new FragmentCell(
      this.ctx.storage,
      catalog,
      runtimesOver(this.env.RUNTIME_SERVICE),
      {
        set: (at) => void this.ctx.storage.setAlarm(at),
        delete: () => void this.ctx.storage.deleteAlarm(),
      },
      // its Worker Loader, Workflows and Durable Object classes, bound when the fragment declares
      // them (cloudflare.ts `cloudflareConfig`)
      {
        loader: this.env.LOADER,
        workflows: workflowBindings(catalog, this.env),
        objects: objectBindings(catalog, this.env),
      },
      // its other instances (keyed fragment instances, statewalker-root#954), in this Worker
      this.env.INSTANCE,
    );

    call(method: string, args: unknown[] = []) {
      return dispatch("fragment", this.cell, method, args);
    }

    /** The Durable Object's alarm: the instance's own (`ctx.alarm`, fragment-cell.ts). */
    alarm() {
      return this.cell.alarm();
    }
  }

  const PINNED = [
    "invoke",
    "jobReport",
    "jobRead",
    "jobCancel",
    "jobStep",
    "instanceAdd",
    "instanceDelete",
  ];
  class FragmentEntrypoint extends WorkerEntrypoint<FragmentEnv> implements FragmentService {
    async call(name: string, method: string, args: unknown[] = []) {
      const runtime = runtimeOf(name, fragment.id);
      if (!runtime) throw new Error(`"${name}" is not an instance of "${fragment.id}"`);
      // the methods whose first arguments name the instance's runtime and fragment: those the
      // binding's name says, never the caller's (a job's: statewalker/statewalker-root#880); an
      // invoke's key too (its sixth argument), the one the name says or none
      const key = instanceOf(name)?.key;
      const sent = PINNED.includes(method)
        ? [runtime, fragment.id, ...(args as unknown[]).slice(2)]
        : args;
      if (method === "invoke") {
        sent.length = Math.min(sent.length, 5);
        if (key !== undefined) sent.push(...Array(5 - sent.length).fill(undefined), key);
      }
      // biome-ignore lint/suspicious/noExplicitAny: the method arrives as a string; the instance checks it
      return this.env.INSTANCE.getByName(name).call(method as any, sent as any);
    }

    /** No route: instances are reached only through the app runtime's binding. */
    fetch() {
      return new Response("Not found", { status: 404 });
    }
  }

  /** The fragment's Workflows' entrypoints (statewalker/statewalker-root#879), one class each,
   * by the names its Worker's `workflows` give them: a run is the class the fragment declares,
   * its server methods on this Worker's instances. */
  const workflows = fragmentWorkflowClasses(
    catalog,
    WorkflowEntrypoint,
    (env: FragmentEnv) => env.INSTANCE,
  );

  return { FragmentDO, FragmentEntrypoint, workflows };
}
