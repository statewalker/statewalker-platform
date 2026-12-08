// The `org.statewalker.fragment-files/mount-types` point's contract (fragment.client.jsonc). A mount type
// names, in its `reference`, an export that builds a mount source from the context; the files
// fragment mounts what the source gives, live, each mount a root of the Explorer
// (`file:///<id>/…`). Other fragments import these types by path; nothing here runs.
import type { FilesApi } from "@statewalker/webrun-files";

/** A mount a source gives: ready with its FilesApi, or unavailable with the reason. */
export interface MountDescriptor {
  /** The mount's segment, `file:///<id>/…`: `^[a-z][a-z0-9-]{0,62}$`. */
  readonly id: string;
  /** The Explorer's root label (already in the interface language). */
  readonly title: string;
  /** A WORKBENCH_ICONS name (`cloud`, `database`, …). */
  readonly icon?: string;
  readonly status: "ready" | "unavailable";
  /** Why the mount is unavailable, shown under its root (localised by the contributor). */
  readonly reason?: string;
  /** The mount's files, present when ready. */
  readonly files?: FilesApi;
  /** The backend shown in File Properties (`s3`). */
  readonly backend?: string;
}

/** What a mount type's referenced export returns: the mounts now, and when they change. */
export interface MountSource {
  /** The mounts now; called again after each `onChange`. */
  mounts(): Promise<readonly MountDescriptor[]> | readonly MountDescriptor[];
  /** Follow changes of the mounts. Returns a disposer. */
  onChange(listener: () => void): () => void;
  /** Optional: release what the source holds once its mount type goes. */
  dispose?(): void;
}

/** The context a mount source is built with. */
export interface MountSourceContext {
  /** The contributing fragment's id. */
  readonly fragment: string;
}

/** The export a `mount-types` extension's `reference` names. */
export type MountSourceFactory = (
  context: MountSourceContext,
) => MountSource | Promise<MountSource>;

/** A `mount-types` extension's data. */
export interface MountTypeData {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly icon?: string;
  readonly reference: { readonly module: string; readonly export: string };
}

/** A mount's id: the segment of its URIs. */
export const MOUNT_ID_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;
