// The S3 fragment's public contract: its commands (for the menus, the storages page and agents)
// with their title, input, output and errors (Valibot, plain JSON Schema at run time; ADR
// fragment-declaration-api), its page's view object id, and the typed change that reloads it. A
// connection is a project of the workspace, `s3-<id>`, whose storage is `{ backend: "s3", s3: { …
// } }`; its secret key is never answered back.

import { changeToken, commandToken } from "@statewalker/core.kernel";
import { toStandardJsonSchema as json } from "@valibot/to-json-schema";
import * as v from "valibot";

export const ID = "system.s3";

/** The storages page's view object. */
export const STORAGES_VIEW = "storages";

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

const Info = v.object({
  id: v.string(),
  title: v.string(),
  /** The project it is mounted as: `s3-<id>`. */
  project: v.string(),
  endpoint: v.string(),
  region: v.string(),
  bucket: v.string(),
  prefix: v.string(),
  pathStyle: v.boolean(),
  accessKeyId: v.string(),
});

/** A connection as answered: no secret key. */
export type S3ConnectionInfo = v.InferOutput<typeof Info>;

const text = (what: string) => v.optional(v.pipe(v.string(), v.description(what)));
/** A connection's fields (but its id); what is missing is asked in a dialog. */
const Fields = {
  title: text("Its name, as the explorer shows it"),
  endpoint: text("The store's URL (https://s3.amazonaws.com, a MinIO's)"),
  region: text('Its region ("us-east-1" when empty)'),
  bucket: text("The bucket"),
  prefix: text('A folder in the bucket ("team/docs"), or empty'),
  pathStyle: v.optional(
    v.pipe(
      v.boolean(),
      v.description("Path-style addresses (MinIO, RustFS need them); default true"),
    ),
  ),
  accessKeyId: text("The access key's id"),
  secretAccessKey: text("The secret access key: kept in the user's vault, never answered back"),
};
const StorageId = v.pipe(
  v.string(),
  v.regex(STORAGE_ID),
  v.description(
    "Its id: lower-case letters, digits and dashes, at most 40 (from its name when absent)",
  ),
);
const Input = v.strictObject({ id: v.optional(StorageId), ...Fields });

/** A connection's fields; what is missing is asked in a dialog. */
export type S3ConnectionInput = v.InferInput<typeof Input>;

const Status = v.union([
  v.object({ ok: v.literal(true) }),
  v.object({ ok: v.literal(false), error: v.string() }),
]);
const Saved = v.union([
  v.object({ ...Info.entries, status: Status }),
  v.object({ cancelled: v.literal(true) }),
]);
const Known = v.pipe(v.string(), v.description("The storage's id"));

const NotFound = json(v.pipe(v.object({ id: v.string() }), v.description('No S3 storage "{id}"')));
const Missing = json(
  v.pipe(v.object({ field: v.string() }), v.description("S3 storage: {field} is needed")),
);
const VaultRefused = json(
  v.pipe(
    v.object({ reason: v.string() }),
    v.description("The secret key was not stored: {reason}"),
  ),
);
const NotEndpoint = json(
  v.pipe(v.object({ endpoint: v.string() }), v.description("Not an endpoint URL: {endpoint}")),
);

/** Adds a connection and mounts it; asks for its fields unless all are given. */
export const AddConnection = commandToken(`${ID}/add-connection`, {
  title: "Add S3 Storage…",
  input: json(Input),
  output: json(Saved),
  errors: {
    exists: json(v.pipe(v.object({ id: v.string() }), v.description('S3 storage "{id}" exists'))),
    missing: Missing,
    "not-endpoint": NotEndpoint,
    vault: VaultRefused,
  },
});

/** Changes a connection (asked in a dialog unless `ask` is false); an empty secret keeps the
 * stored one, unless the endpoint, bucket, prefix or key id changed. */
export const EditConnection = commandToken(`${ID}/edit-connection`, {
  title: "Edit S3 Storage…",
  input: json(
    v.strictObject({
      id: Known,
      ask: v.optional(
        v.pipe(v.boolean(), v.description("Ask for the fields in a dialog (default true)")),
      ),
      ...Fields,
    }),
  ),
  output: json(Saved),
  errors: {
    "not-found": NotFound,
    "secret-again": json(
      v.pipe(
        v.object({}),
        v.description("A new endpoint, bucket, folder or key ID needs the secret key again"),
      ),
    ),
    missing: Missing,
    "not-endpoint": NotEndpoint,
    vault: VaultRefused,
  },
});

export const RemoveConnection = commandToken(`${ID}/remove-connection`, {
  title: "Remove S3 Storage",
  input: json(
    v.strictObject({
      id: Known,
      confirm: v.optional(
        v.pipe(v.boolean(), v.description("Ask the person to confirm (default true)")),
      ),
    }),
  ),
  output: json(v.object({ removed: v.boolean() })),
  errors: { "not-found": NotFound },
});

/** Lists the bucket once with the stored key. */
export const TestConnection = commandToken(`${ID}/test-connection`, {
  title: "Test S3 Connection",
  input: json(v.strictObject({ id: Known })),
  output: json(Status),
  errors: { "not-found": NotFound },
});

export const ListConnections = commandToken(`${ID}/list-connections`, {
  title: "S3 storages",
  input: json(v.object({})),
  output: json(v.object({ connections: v.array(Info) })),
});

export const ShowStorages = commandToken(`${ID}/show-storages`, {
  title: "S3 Storages",
  // a menu item may pass more (none of its own)
  input: json(v.object({})),
  output: json(v.object({ surfaceId: v.string() })),
});

/** The S3 storages changed (added, edited, removed): the storages page reloads. */
export const StoragesChanged = changeToken(`${ID}/storages-changed`);
