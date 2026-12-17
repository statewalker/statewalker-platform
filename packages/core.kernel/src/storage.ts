// The storage types the model names: a cell's key-value store (`Kv`) and a project's storage as
// its declaration names it (`FilesSpec`). Their implementations are in core.app-runtime (files-backends.ts, kv.ts) and the hosts, which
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
