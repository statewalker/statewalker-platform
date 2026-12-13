// PROTOTYPE: what every app runtime provides to every fragment, as tokens (cells/runtime-cell.ts
// registers the providers). Fragments import these, never the runtime itself.

import type { ViewRef } from "../views/runtime-views.ts";
import { adapterToken, type CommandToken } from "./tokens.ts";
import type { ProjectDeclaration } from "./workspace.ts";

export interface SettingsApi {
  /** The value and the scope it came from: project, workspace, profile, application, fragment. */
  resolve(key: string): Promise<{ value: unknown; from: string }>;
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): void;
}

export interface VaultApi {
  keys(): Promise<string[]>;
  /** A sealed value: only the client (the vault's password holder) opens it. */
  sealed(key: string): Promise<unknown>;
}

/** Settings by scope, at workspace and project level. Keys are "<fragment-id>/<key>". */
export const Settings = adapterToken<SettingsApi>("runtime/settings");
export const Vault = adapterToken<VaultApi>("runtime/vault");

/** The runtime's view hub, as fragments reach it: publish a view object (every subscriber
 * connection gets its surface), reload or close one. */
export interface ViewsApi {
  /** Publishes the object (loading it), or finds it open; returns its id (= its surface id). */
  open(ref: ViewRef): Promise<string>;
  reload(id: string): Promise<void>;
  close(id: string): void;
  /** The ids of the open objects. */
  list(): Promise<string[]>;
}

export const Views = adapterToken<ViewsApi>("runtime/views");

/** The runtime's own methods a command may call (its `scope.runtime`). */
export interface RuntimeApi {
  addProject(declaration: ProjectDeclaration): void;
  run<A, R>(command: CommandToken<A, R>, args: A): Promise<R>;
  /** The names of the files backends this host registered (storage/files-backends.ts). */
  backends(): string[];
}
