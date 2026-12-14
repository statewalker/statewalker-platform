// The ID fragment's public contract: its commands (for the menus, the storages page and agents)
// and its page's view object id. A connection is a project of the workspace, `s3-<id>`, whose
// storage is `{ backend: "s3", s3: { … } }`; its secret key is never answered back.

import { commandToken } from "../../src/model/tokens.ts";

export const ID = "system.s3";

/** The ID storages page's view object. */
export const STORAGES_VIEW = "storages";

/** A connection as answered: no secret key. */
export interface S3ConnectionInfo {
  id: string;
  title: string;
  /** The project it is mounted as: `s3-<id>`. */
  project: string;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  pathStyle: boolean;
  accessKeyId: string;
}

/** A connection's fields; what is missing is asked in a dialog. */
export interface S3ConnectionInput {
  id?: string;
  title?: string;
  endpoint?: string;
  region?: string;
  bucket?: string;
  prefix?: string;
  pathStyle?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
}

type Status = { ok: true } | { ok: false; error: string };

/** Adds a connection and mounts it; asks for its fields unless all are given. */
export const AddConnection = commandToken<
  S3ConnectionInput,
  (S3ConnectionInfo & { status: Status }) | { cancelled: true }
>(`${ID}/add-connection`);
/** Changes a connection (asked in a dialog unless `secretAccessKey` or no key field changes);
 * an empty secret keeps the stored one, unless the endpoint, bucket, prefix or key id changed. */
export const EditConnection = commandToken<
  S3ConnectionInput & { id: string; ask?: boolean },
  (S3ConnectionInfo & { status: Status }) | { cancelled: true }
>(`${ID}/edit-connection`);
export const RemoveConnection = commandToken<
  { id: string; confirm?: boolean },
  { removed: boolean }
>(`${ID}/remove-connection`);
/** Lists the bucket once with the stored key. */
export const TestConnection = commandToken<{ id: string }, Status>(`${ID}/test-connection`);
export const ListConnections = commandToken<
  Record<string, never>,
  { connections: S3ConnectionInfo[] }
>(`${ID}/list-connections`);
export const ShowStorages = commandToken<Record<string, never>, { surfaceId: string }>(
  `${ID}/show-storages`,
);
