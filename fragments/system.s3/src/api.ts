// The S3 fragment's public contract: its commands (for the menus, the storages page and agents)
// with their title, input, output and errors (core.sdk's schema builders, plain JSON
// Schema; ADR fragment-declaration-api, amended 2026-12-21), its page's view object id, and the typed change that reloads it. A
// connection is a project of the workspace, `s3-<id>`, whose storage is `{ backend: "s3", s3: { …
// } }`; its secret key is never answered back.

import type { ArgsOf } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "system.s3";
const { command, change, key } = declare(ID);

/** The storages page's view object. */
export const STORAGES_VIEW = "storages";
/** Its view type. */
export const STORAGES_TYPE = key(STORAGES_VIEW);

/** A storage's id: lower-case letters, digits and dashes, 1 to 40, a letter or digit first. */
const STORAGE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** An S3 (or S3-compatible) bucket, as a project's storage names it:
 * `{ backend: "s3", s3: S3Connection }`. */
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

const InfoFields = {
  id: s.string(),
  title: s.string(),
  /** The project it is mounted as: `s3-<id>`. */
  project: s.string(),
  endpoint: s.string(),
  region: s.string(),
  bucket: s.string(),
  prefix: s.string(),
  pathStyle: s.boolean(),
  accessKeyId: s.string(),
};
const Info = s.object(InfoFields);

/** A connection as answered: no secret key. */
export type S3ConnectionInfo = Infer<typeof Info>;

const text = (what: string) => s.optional(s.string({ description: what }));
/** A connection's fields (but its id); what is missing is asked in a dialog. */
const Fields = {
  title: text("Its name, as the explorer shows it"),
  endpoint: text("The store's URL (https://s3.amazonaws.com, a MinIO's)"),
  region: text('Its region ("us-east-1" when empty)'),
  bucket: text("The bucket"),
  prefix: text('A folder in the bucket ("team/docs"), or empty'),
  pathStyle: s.optional(
    s.boolean({ description: "Path-style addresses (MinIO, RustFS need them); default true" }),
  ),
  accessKeyId: text("The access key's id"),
  secretAccessKey: text("The secret access key: kept in the user's vault, never answered back"),
};
const StorageId = s.string({
  pattern: STORAGE_ID,
  description:
    "Its id: lower-case letters, digits and dashes, at most 40 (from its name when absent)",
});

const Status = s.union([
  s.object({ ok: s.literal(true) }),
  s.object({ ok: s.literal(false), error: s.string() }),
]);
const Saved = s.union([
  s.object({ ...InfoFields, status: Status }),
  s.object({ cancelled: s.literal(true) }),
]);
const Known = s.string({ description: "The storage's id" });

const NotFound = s.object({ id: s.string() }, { description: 'No S3 storage "{id}"' });
const Missing = s.object({ field: s.string() }, { description: "S3 storage: {field} is needed" });
const VaultRefused = s.object(
  { reason: s.string() },
  { description: "The secret key was not stored: {reason}" },
);
const NotEndpoint = s.object(
  { endpoint: s.string() },
  { description: "Not an endpoint URL: {endpoint}" },
);

/** Adds a connection and mounts it; asks for its fields unless all are given. */
export const AddConnection = command("add-connection", {
  title: "Add S3 Storage…",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: { id: s.optional(StorageId), ...Fields },
  output: Saved,
  errors: {
    exists: s.object({ id: s.string() }, { description: 'S3 storage "{id}" exists' }),
    "no-s3": s.object({}, { description: "This server connects no S3 storages" }),
    missing: Missing,
    "not-endpoint": NotEndpoint,
    vault: VaultRefused,
  },
});

/** A connection's fields; what is missing is asked in a dialog. */
export type S3ConnectionInput = ArgsOf<typeof AddConnection>;

/** Changes a connection (asked in a dialog unless `ask` is false); an empty secret keeps the
 * stored one, unless the endpoint, bucket, prefix or key id changed. */
export const EditConnection = command("edit-connection", {
  title: "Edit S3 Storage…",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: {
    id: Known,
    ask: s.optional(s.boolean({ description: "Ask for the fields in a dialog (default true)" })),
    ...Fields,
  },
  output: Saved,
  errors: {
    "not-found": NotFound,
    "secret-again": s.object(
      {},
      { description: "A new endpoint, bucket, folder or key ID needs the secret key again" },
    ),
    missing: Missing,
    "not-endpoint": NotEndpoint,
    vault: VaultRefused,
  },
});

export const RemoveConnection = command("remove-connection", {
  title: "Remove S3 Storage",
  categories: ["Files"],
  tags: ["storages.manage"],
  input: {
    id: Known,
    confirm: s.optional(s.boolean({ description: "Ask the person to confirm (default true)" })),
  },
  output: s.object({ removed: s.boolean() }),
  errors: { "not-found": NotFound },
});

/** Lists the bucket once with the stored key. */
export const TestConnection = command("test-connection", {
  title: "Test S3 Connection",
  categories: ["Files"],
  tags: ["storages.run"],
  input: { id: Known },
  output: Status,
  errors: { "not-found": NotFound },
});

export const ListConnections = command("list-connections", {
  title: "S3 storages",
  categories: ["Files"],
  tags: ["storages.read"],
  access: "read",
  input: s.object({}),
  output: s.object({ connections: s.array(Info) }),
});

export const ShowStorages = command("show-storages", {
  title: "S3 Storages",
  categories: ["Files"],
  tags: ["storages"],
  access: "read",
  // a menu item may pass more (none of its own)
  input: s.object({}),
  output: s.object({ surfaceId: s.string() }),
});

/** The S3 storages changed (added, edited, removed): the storages page reloads. */
export const StoragesChanged = change("storages-changed");
