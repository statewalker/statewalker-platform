// The storage types the model names: a cell's key-value store (`Kv`) and a project's storage as
// its declaration names it (`FilesSpec`). Their implementations stay in src/storage/, which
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
  /** s3: the bucket and its keys (the secret never leaves the runtime and the files instance). */
  s3?: S3Connection;
}

/** An S3 (or S3-compatible) bucket, as a `FilesSpec` names it. */
export interface S3Connection {
  endpoint: string;
  region: string;
  bucket: string;
  /** A folder in the bucket ("team/docs"), or "". */
  prefix?: string;
  /** Path-style addresses (MinIO, RustFS need them); default true. */
  pathStyle?: boolean;
  accessKeyId: string;
  secretAccessKey: string;
}
