// Client attach (statewalker/statewalker-root#739): a client (a page, a tool) attaches to an app
// runtime and builds its own Workspace from what the runtime describes, with the same tokens as
// on the server. The runtime stays authoritative: the client's adapters come from the fragments'
// client halves and either work locally or call the runtime through its edge (its commands, and
// resources' bytes by its content route). Nothing else of the runtime is reachable: the edge is
// closed (docs/platform-notes.md §20).
//
//   runtime                                   client
//   attach()  ── AttachSnapshot (JSON) ──────> attachWorkspace(snapshot, link, halves)
//   workspace.onChange ── RuntimeEvent ──────> attached.apply(event) -> workspace.changed(uri)
//
// Sources: the spec statewalker-root#732 ("Clients attach … receive the manifests' snapshot … build
// the client-side Workspace … adapters local or proxied over the app runtime's commands … events
// over the WebSocket"); kernel-legacy.core's contribution snapshots.

import type { Level } from "./adaptable.js";
import type { Contribution } from "./fragment.js";
import { type Provider, Registry } from "./registry.js";
import { Content, type ContentApi } from "./runtime-api.js";
import type { CommandAccess, CommandToken } from "./tokens.js";
import { type MountDeclaration, Workspace } from "./workspace.js";

/** What the edge offers a client: the runtime's commands by id, and resources' bytes by URI. */
export interface RuntimeLink {
  /** Runs a command of the runtime; its reply is JSON. */
  run(command: string, args?: unknown): Promise<unknown>;
  content: {
    /** The bytes; undefined when the resource has none. */
    read(uri: string): Promise<Uint8Array | undefined>;
    write(uri: string, bytes: Uint8Array): Promise<void>;
  };
}

/** A provider as data: what the registry says of it, without its code. */
export type ProviderInfo = Omit<Provider, "create">;

/** A fragment's client half, as the runtime lists it: the module the page imports. */
export interface ClientModuleInfo {
  id: string;
  /** A file of the page's own build (`fragments/<id>.js`), or, with `hash`, the address of an
   * installed archive's client half (`archives/<id>/<hash>.js`). */
  module: string;
  /** An installed archive's client half: the first 16 hex digits of its code's SHA-256. The page
   * reads the code with the runtime's `clientHalf(id, hash)` and checks it. */
  hash?: string;
  /** The hash of that client half's styles, read and checked the same way. */
  styles?: string;
  components: readonly string[];
}

/** What a client receives when it attaches: JSON all through. */
export interface AttachSnapshot {
  /** The runtime, "<user>/<name>". */
  id: string;
  mounts: (string | MountDeclaration)[];
  /** Every provider the runtime's registry holds (what its handles can offer there). */
  providers: ProviderInfo[];
  commands: { id: string; source: string; title?: string; access: CommandAccess }[];
  /** The client halves of its fragments. */
  clients: ClientModuleInfo[];
}

/** What a runtime pushes to its attached clients. */
export type RuntimeEvent = { type: "resource-changed"; uri: string };

export const isRuntimeEvent = (value: unknown): value is RuntimeEvent =>
  !!value &&
  typeof value === "object" &&
  (value as RuntimeEvent).type === "resource-changed" &&
  typeof (value as RuntimeEvent).uri === "string";

/** The runtime's side: its registry and mounts as an `AttachSnapshot`. */
export function snapshotOf(
  registry: Registry,
  o: { id: string; mounts: (string | MountDeclaration)[]; clients: ClientModuleInfo[] },
): AttachSnapshot {
  const defined = <T extends object>(value: T): T =>
    Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
  return {
    id: o.id,
    mounts: o.mounts,
    providers: registry.providers().map(({ create: _, ...info }) => defined(info)),
    commands: registry
      .commands()
      .map(({ id, source, title }) =>
        defined({ id, source, title, access: registry.command(id)?.access ?? "write" }),
      ),
    clients: o.clients,
  };
}

/** A command of the runtime as a typed function: what a client half's adapter calls. */
export const proxyCommand =
  <A, R>(link: RuntimeLink, token: CommandToken<A, R>) =>
  (args: A): Promise<R> =>
    link.run(token.id, args) as Promise<R>;

/** A fragment's client half, as far as the workspace is concerned: the adapters it provides on
 * the client (`provide(...)`, over the link it gets). */
export interface ClientHalf {
  id: string;
  contributes?: (link: RuntimeLink) => Contribution[];
}

export interface AttachedWorkspace {
  snapshot: AttachSnapshot;
  registry: Registry;
  workspace: Workspace;
  /** Applies an event the runtime pushed: a changed resource's memos recompute, listeners hear. */
  apply(event: RuntimeEvent): void;
  /** Events may have been missed (the events connection closed and opened again): every
   * resource the client has made recomputes, as if each had changed. */
  reset(): void;
}

/** Builds the client's Workspace: the snapshot's mounts; the runtime's `Content` over the content
 * route; each client half's adapters. Throws on a half that contributes anything but adapters
 * (commands, views and menus live in the runtime). */
export function attachWorkspace(
  snapshot: AttachSnapshot,
  link: RuntimeLink,
  halves: readonly ClientHalf[],
): AttachedWorkspace {
  const registry = new Registry();
  registry.add({
    id: Content.id,
    level: "resource" satisfies Level,
    source: "runtime",
    create: (resource): ContentApi => ({
      bytes: () => link.content.read(resource.uri),
      write: (bytes) => link.content.write(resource.uri, bytes),
    }),
  });
  for (const half of halves) {
    const contributions = half.contributes?.(link) ?? [];
    const other = contributions.find((c) => c.kind !== "adapter");
    if (other)
      throw new Error(
        `Client half of "${half.id}": a client contributes adapters only, not a ${other.kind}`,
      );
    for (const c of contributions)
      if (c.kind === "adapter") registry.add({ ...c, source: half.id });
  }
  const workspace = new Workspace({ id: snapshot.id, registry, mounts: snapshot.mounts });
  return {
    snapshot,
    registry,
    workspace,
    apply(event) {
      if (event.type === "resource-changed") workspace.changed(event.uri);
    },
    reset() {
      for (const mount of workspace.mounts())
        for (const resource of mount.resources()) workspace.changed(resource.uri);
    },
  };
}
