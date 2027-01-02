// PROTOTYPE: the Worker. Three Durable Object classes, each a thin shell over a host-free cell,
// and a JSON API. Runs unchanged on workerd and CellB (wrangler.jsonc). On Cloudflare it is the
// app runtime's Worker: FragmentDO is not bound there, each fragment's instances live in that
// fragment's own Worker, reached through a service binding (cloudflare.ts `cellEnv`,
// fragment-worker.ts).
//
// Simplified against kernel-legacy.core (docs/platform-notes.md §3): one Worker holds every class ("stub" placement of
// do-active-runtime); one generic FragmentDO hosts every fragment's server half, named
// "<app runtime>/<fragment id>"; one RPC method per class, `call(method, args)`, answering only the
// methods its kind lists (core.host rpc.ts). Requests go through the edge (@statewalker/core.host/edge):
// the runtime's public methods, the content route and the WebSocket upgrades; the debug routes
// only with DEBUG_API = "1".
//
// Subscribers of the runtime's view hub connect with a WebSocket: GET /ws/runtime/<name> is
// forwarded to that runtime's Durable Object, which accepts the socket and serves its hub over it
// (core.host runtime-cell.ts `serve`). A page serves the storages it holds to the runtime the same
// way, GET /ws/storage/<name> (`serveStorage`). The socket is a standard one (`accept()`), so the object
// stays in memory while someone watches; hibernatable sockets are not tried here (docs/platform-notes.md §11).

import { DurableObject, WorkerEntrypoint, WorkflowEntrypoint } from "cloudflare:workers";
import type { AlarmPort, Env, RepositoryPort } from "@statewalker/core.host";
import {
  AddressesCell,
  ArchiveStoreCell,
  connectionOf,
  dispatch,
  FragmentCell,
  type FragmentWorkflowClass,
  fragmentWorkflowClasses,
  type Kind,
  ProfileCell,
  RuntimeCell,
  socketPort,
  workflowBindings,
} from "@statewalker/core.host";
import { edge } from "@statewalker/core.host/edge";
import {
  type Catalog,
  type HostBindings,
  type InstanceFacets,
  objectBindings,
  shippedAt,
} from "@statewalker/core.sdk";
import { bearer } from "@statewalker/core.sdk/access/tokens";
import { cellEnv, RUNTIME_SERVICE_METHODS, type RuntimeService } from "./cloudflare.js";
import {
  fragmentSupervision,
  fragmentWorkflowClass,
  loaderForwardClass,
  type SupervisorEnv,
  type SupervisorState,
} from "./fragment-supervisor.js";
import type { SharedModulesMap } from "./shared-modules.js";

declare const WebSocketPair: new () => { 0: WebSocket; 1: WebSocket & { accept(): void } };

/** The app runtime's Worker for `catalog`: its three Durable Object classes and its fetch (the
 * edge). An application's entry binds its catalog and exports these under their names, as
 * workerd and wrangler expect (`export const { AppRuntimeDO, … } = runtimeWorker(catalog)`). */
export function runtimeWorker(catalog: Catalog, options: WorkerOptions = {}): RuntimeWorker {
  abstract class Cell extends DurableObject<Env> {
    abstract cell: object;
    abstract kind: Kind;

    /** Where this object's alarm goes: the `alarms` option's port, else its own storage's. */
    protected alarmPort(kind: AlarmContext["kind"]): AlarmPort {
      return alarmPortOf(this.ctx, this.env, kind, options);
    }

    call(method: string, args: unknown[] = []) {
      return dispatch(this.kind, this.cell, method, args);
    }
  }

  class AppRuntimeDO extends Cell {
    kind = "runtime" as const;
    cell = new RuntimeCell(
      this.ctx.storage,
      cellEnv(this.env),
      catalog,
      this.alarmPort("runtime"),
      options.repository?.({ ctx: this.ctx, env: this.env }),
    );

    /** The Durable Object's alarm: a removed runtime's window closing (runtime-cell.ts). */
    alarm() {
      return this.cell.alarm();
    }

    /** A subscriber connection to the view hub (/ws/runtime/…), or a page's storage connection
     * (/ws/storage/…: the storages it holds, @statewalker/core.host's page-files.ts). */
    fetch(request: Request): Response {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
        return new Response("expected a WebSocket upgrade", { status: 426 });
      const at = connectionOf(new URL(request.url).pathname);
      if (!at) return new Response("expected /ws/<kind>/<runtime>", { status: 404 });
      // the edge checked the token; the runtime decides whether its user may connect
      const admitted = this.cell.admit(bearer(request) ?? "", at.name, at.kind);
      if ("status" in admitted)
        return Response.json(
          {
            error: {
              code: { 401: "unauthenticated", 403: "forbidden", 404: "not-found" }[admitted.status],
              message: admitted.error,
            },
          },
          admitted,
        );
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      server.accept();
      const stop = this.cell.connect(at.kind, socketPort(server) as never, admitted, () =>
        server.close(1008, "access taken back"),
      );
      server.addEventListener("close", () => stop());
      server.addEventListener("error", () => stop());
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }
  }

  class FragmentDO extends Cell {
    kind = "fragment" as const;
    cell = new FragmentCell(
      this.ctx.storage,
      catalog,
      this.env.RUNTIME,
      this.alarmPort("fragment"),
      // the Worker's Worker Loader, Workflows and Durable Object classes, for the fragments that
      // declare them (statewalker-platform#413, statewalker/statewalker-root#879, #940)
      {
        loader: this.env.LOADER,
        facets: (this.ctx as unknown as { facets?: InstanceFacets }).facets,
        shipped: shippedOf(this.env),
        bigFiles: this.env.BIG_FILES,
        workflows: workflowBindings(catalog, this.env),
        objects: objectBindings(catalog, this.env),
      },
      // its fragment's other instances (keyed fragment instances, statewalker-root#954)
      cellEnv(this.env).FRAGMENT,
      // the server halves its app runtime installed from the archive store, each in a facet
      // (statewalker/statewalker-root#981): with the host's shared modules only
      options.shared
        ? fragmentSupervision(
            this.ctx as unknown as SupervisorState,
            this.env as unknown as SupervisorEnv,
            options.shared,
          )
        : undefined,
    );

    /** The Durable Object's alarm: the instance's own (`ctx.alarm`, fragment-cell.ts). */
    alarm() {
      return this.cell.alarm();
    }
  }

  class ProfileDO extends Cell {
    kind = "profile" as const;
    cell = new ProfileCell(this.ctx.storage, {
      alarms: this.alarmPort("profile"),
      env: cellEnv(this.env),
    });

    /** The Durable Object's alarm: the clean-up of the night (profile-cell.ts). */
    alarm() {
      return this.cell.alarm();
    }
  }

  /** The host's archive store (statewalker/statewalker-root#980), one object named "host": an
   * application binds it as `STORE` (`ARCHIVE_STORE_OBJECT`) to install fragments from it. */
  class ArchiveStoreDO extends Cell {
    kind = "store" as const;
    cell = new ArchiveStoreCell(this.ctx.storage);
  }

  /** The host's public addresses (statewalker/statewalker-root#1166), one object named "host": an
   * application binds it as `ADDRESSES` to open things to visitors, with `PUBLIC_ORIGIN`. */
  class AddressesDO extends Cell {
    kind = "addresses" as const;
    cell = new AddressesCell(this.ctx.storage);
  }

  /** What a fragment Worker's binding back (RUNTIME_SERVICE) reaches on Cloudflare: only the
   * app runtime methods an instance calls on every host (#428). */
  class RuntimeEntrypoint extends WorkerEntrypoint<Env> implements RuntimeService {
    async call(name: string, method: string, args: unknown[] = []) {
      if (!RUNTIME_SERVICE_METHODS.includes(method))
        throw new Error(`"${method}" is not answered to a fragment's Worker`);
      // biome-ignore lint/suspicious/noExplicitAny: one of the methods above, checked
      return this.env.RUNTIME.getByName(name).call(method as any, args as any);
    }
  }

  /** The catalog's Workflows' entrypoints (statewalker/statewalker-root#879), one class each, by
   * the names its Workflows configuration gives them (`catalogWorkflows`): a run is the class its
   * fragment declares. */
  const workflows = fragmentWorkflowClasses(
    catalog,
    WorkflowEntrypoint,
    (env: Env) => cellEnv(env).FRAGMENT,
  );

  const handler = {
    fetch: (request: Request, env: Env): Promise<Response> => edge(request, cellEnv(env)),
  };

  return {
    AppRuntimeDO,
    FragmentDO,
    ProfileDO,
    ArchiveStoreDO,
    AddressesDO,
    RuntimeEntrypoint,
    LoaderForward: loaderForwardClass(),
    FragmentWorkflow: fragmentWorkflowClass(
      options.shared ?? { modules: {}, imports: {} },
      (env: Env) => cellEnv(env).FRAGMENT,
    ),
    workflows,
    default: handler,
  };
}

/** The shipped files a Worker reaches (core.sdk shipped.ts): its binding's, or those served at
 * `SHIPPED_URL` (a tab's). */
export const shippedOf = (env: Pick<Env, "SHIPPED" | "SHIPPED_URL">): HostBindings["shipped"] =>
  env.SHIPPED ?? (env.SHIPPED_URL ? shippedAt(env.SHIPPED_URL) : undefined);

/** What a Durable Object's alarm port is made from: its state, its env and its kind. */
export interface AlarmContext {
  ctx: {
    id: { name?: string };
    storage: { setAlarm(at: number): Promise<void>; deleteAlarm(): Promise<void> };
  };
  env: unknown;
  kind: "runtime" | "fragment" | "profile";
}

/** Options of `runtimeWorker` and `fragmentWorker`. */
export interface WorkerOptions {
  /**
   * The alarm port of each app runtime and fragment instance: where a removed runtime's window
   * and an instance's `ctx.alarm` are set and cleared. By default an object's own alarm
   * (`ctx.storage.setAlarm`). A Durable Object facet cannot set alarms, so the supervisor that
   * runs these classes in a facet passes a port that reaches the supervisor, whose own alarm then
   * calls the facet's `call("alarm")` (statewalker/statewalker-root#995).
   */
  alarms?: (object: AlarmContext) => AlarmPort;
  /**
   * The host release's shared modules (shared-modules.ts; @statewalker/devkit.app.node's
   * `buildSharedModules`, with `FACET_SPECIFIER` among them). Given, a fragment instance whose app
   * runtime installed the fragment from the archive store runs that archive's server half in a
   * facet, loaded at run time (fragment-supervisor.ts, statewalker/statewalker-root#981); the
   * Worker then binds `STORE` and `LOADER`, and its entry exports `LoaderForward`; with
   * `FRAGMENT_WORKFLOW` (workerd-config.ts) declared and `FragmentWorkflow` exported, those
   * fragments' Workflows run too (statewalker/statewalker-root#983). Without it, every instance runs the catalog's compiled-in server part.
   */
  shared?: SharedModulesMap;
  /**
   * The app runtime's port to the supervisor that loads its code per repository version
   * (runtime-supervisor.ts, statewalker/statewalker-root#982): what lets it install a fragment
   * found only in the archive store. None by default: the runtime has its compiled-in catalog.
   */
  repository?: (object: Omit<AlarmContext, "kind">) => RepositoryPort;
}

/** The alarm port of the object `ctx`, by `options` (worker.ts, fragment-worker.ts). */
export function alarmPortOf(
  ctx: AlarmContext["ctx"],
  env: unknown,
  kind: AlarmContext["kind"],
  options: WorkerOptions,
): AlarmPort {
  return (
    options.alarms?.({ ctx, env, kind }) ?? {
      set: (at) => void ctx.storage.setAlarm(at),
      delete: () => void ctx.storage.deleteAlarm(),
    }
  );
}

/** A Durable Object class as workerd and wrangler construct it. */
export type DurableObjectClass = new (ctx: never, env: never) => object;

/** What `runtimeWorker` returns: the classes an entry exports under these names, and its fetch. */
export interface RuntimeWorker {
  AppRuntimeDO: DurableObjectClass;
  FragmentDO: DurableObjectClass;
  ProfileDO: DurableObjectClass;
  /** The host's archive store: bound as `STORE` by an application that installs from it. */
  ArchiveStoreDO: DurableObjectClass;
  /** The host's public addresses: bound as `ADDRESSES` by an application that has visitors. */
  AddressesDO: DurableObjectClass;
  /** The entrypoint a fragment Worker's binding back reaches on Cloudflare; an entry exports it
   * under this name. */
  RuntimeEntrypoint: new (
    ctx: never,
    env: never,
  ) => { call(name: string, method: string, args: unknown[]): Promise<unknown> };
  /** The Worker Loader's forwarding entrypoint a loaded fragment that declares `bindings.loader`
   * gets (fragment-supervisor.ts): an entry with `shared` exports it under this name. */
  LoaderForward: new (
    ctx: never,
    env: never,
  ) => object;
  /** The one Workflow class of the fragments loaded at run time (fragment-supervisor.ts): an entry
   * with `shared` that declares `FRAGMENT_WORKFLOW` exports it under this name. */
  FragmentWorkflow: new (
    ctx: never,
    env: never,
  ) => object;
  /** The catalog's Workflows' entrypoint classes, by name (statewalker/statewalker-root#879): an
   * entry exports each under its name (an application's build generates those exports). */
  workflows: Record<string, FragmentWorkflowClass>;
  default: { fetch(request: Request, env: Env): Promise<Response> };
}
