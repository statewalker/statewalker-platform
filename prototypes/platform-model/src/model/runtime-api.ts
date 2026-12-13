// PROTOTYPE: what every app runtime provides to every fragment, as tokens (cells/runtime-cell.ts
// registers the providers). Fragments import these, never the runtime itself.

import type { FilesSpec } from "../storage/files-backends.ts";
import type { View, ViewRef } from "../views/runtime-views.ts";
import { adapterToken, type CommandToken } from "./tokens.ts";
import type { ProjectDeclaration } from "./workspace.ts";

/** Where a setting may be set: the user's profile (every runtime of theirs), this runtime's
 * workspace, or one project. */
export type SettingScope = "user" | "workspace" | "project";

export interface SettingsApi {
  /** The value and the scope it came from: project, workspace, profile, application, fragment. */
  resolve(key: string): Promise<{ value: unknown; from: string }>;
  get(key: string): Promise<unknown>;
  /** Sets the value in `scope` (this adapter's level by default); `undefined` or `null` removes it
   * there (it goes back to the next scope's). */
  set(key: string, value: unknown, scope?: SettingScope): Promise<void>;
  /** The value of every scope that has one (the fragment's default as `default`). */
  inspect(key: string): Promise<Partial<Record<SettingScope | "application" | "default", unknown>>>;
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
  /** An open object's current values, or undefined. */
  get(id: string): Promise<View | undefined>;
  /** Writes fields of an open object (as the app), then reloads it. Does not wait for the
   * reload: an action of that object may be running (and waiting on this). */
  update(id: string, fields: Record<string, unknown>): Promise<void>;
}

export const Views = adapterToken<ViewsApi>("runtime/views");

/** The runtime's own methods a command may call (its `scope.runtime`). */
export interface RuntimeApi {
  addProject(declaration: ProjectDeclaration): void;
  /** Takes a project out of the workspace (its files stay where they are). */
  removeProject(name: string): void;
  /** Renames a project for people, or mounts it elsewhere (`resource://<mountPoint>/…`). */
  updateProject(name: string, patch: { title?: string; mountPoint?: string }): void;
  run<A, R>(command: CommandToken<A, R>, args: A): Promise<R>;
  /** The names of the files backends this host registered (storage/files-backends.ts). */
  backends(): string[];
}

/** Storages a page holds (its browser's OPFS, folders picked there), served to this runtime over
 * the page's storage connection (src/storage/page-files.ts): a project with the backend
 * "page-opfs" or "page-local" calls its FilesApi through it. */
export interface PageFilesApi {
  call(spec: FilesSpec, method: string, args: unknown[]): Promise<unknown>;
}

export const PageFiles = adapterToken<PageFilesApi>("runtime/page-files");
