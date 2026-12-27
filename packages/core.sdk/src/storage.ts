// The storage types the model names: a cell's key-value store (`Kv`) and a project's storage as
// its declaration names it (`FilesSpec`). Their implementations are in core.host (files-backends.ts, kv.ts) and the hosts, which
// re-exports these: the model imports nothing outside itself (statewalker-root#759, S0).

export interface Kv {
  get<T = unknown>(key: string): T | undefined;
  put(key: string, value: unknown): void;
  delete(key: string): void;
  list(prefix?: string): [string, unknown][];
}

/** A project's storage, as its declaration names it. */
export interface FilesSpec {
  backend: string;
  /** sqlite: a name inside the instance; node: a directory; opfs: a directory name. */
  root?: string;
  /** local: the key of a picked folder's handle (hosts/folder-handles.ts). */
  handle?: string;
  /** The backend's own options (`s3`: a bucket and its keys, @statewalker/system.s3/api's
   * `S3Connection`), read by the backend that opens the spec. */
  [option: string]: unknown;
}

/** A storage only a page holds (OPFS, a picked folder), served by the page over its connection. */
export const isPageBackend = (backend: string) => backend.startsWith("page-");

// ---- projects as configured and found (statewalker-root#857, ADR projects-natures-builders-and-history)

/** What `.project/manifest.json` holds: configuration a person writes, never access. */
export interface ProjectManifest {
  name?: string;
  /** Natures turned on (a list), or on and off (`{ "<nature>": true | false }`). */
  natures?: string[] | Record<string, boolean>;
  /** Fragments the project asks for (proposed to the owner when missing). */
  fragments?: string[];
  builders?: unknown[];
  output?: string;
  /** Project-scope settings, "<fragment-id>/<key>" -> value: the narrowest scope. */
  settings?: Record<string, unknown>;
  [field: string]: unknown;
}

/** A project the runtime configuration declares (its `projects`), for a storage that cannot hold
 * `.project/`: `path` is its folder's resource URI. Its fields win over the folder's manifest. */
export interface DeclaredProject extends ProjectManifest {
  path: string;
}

/** A project as found (or declared): plain data, what `Project` holds and what the `Projects`
 * adapter answers a caller (then only what they see). */
export interface ProjectData {
  /** Its folder's resource URI. */
  uri: string;
  /** The declaration's or the manifest's name, else the folder's (unique in a workspace). */
  name: string;
  declared: boolean;
  manifest?: ProjectManifest;
  /** Its manifest is there and is not a JSON object: what it sets is not known. */
  damaged?: boolean;
  natures: string[];
  /** Fragments its natures or manifest ask for that the runtime does not have. */
  missing: string[];
  settings: Record<string, unknown>;
}
