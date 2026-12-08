// The S3 connections: their list in the fragment's settings (`connections`, a hidden JSON string
// setting the Storages view edits) and each one's secret in the vault (`S3_CONNECTION_<ID>`, the
// whole connection with its secret key). Adding, changing and removing a connection writes both,
// through the fragment's own write-only secrets scope: the host's (commands) or the settings
// category view's. Nothing here reads a secret back.
import { settings } from "@statewalker/client.core";
import {
  CONNECTION_ID_PATTERN,
  type S3ConnectionSettings,
  SECRET_FIELDS,
  secretNameOf,
  secretOf,
} from "../shared/connection.js";
import { hostSecrets, type S3SecretScope } from "./host.js";
import { S3, t } from "./i18n.js";

export type { S3ConnectionSettings };

/** What add and update take: a connection, its secret key when it is (re)entered. */
export interface ConnectionInput {
  readonly id?: string;
  readonly title: string;
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly prefix?: string;
  readonly pathStyle?: boolean;
  readonly accessKeyId: string;
  /** Required to add; to update, empty keeps the stored one (only while no key field changes). */
  readonly secretAccessKey?: string;
}

/** A connection refused, with the field at fault. */
export class ConnectionError extends Error {
  readonly field?: string;
  constructor(message: string, field?: string) {
    super(message);
    this.name = "ConnectionError";
    if (field !== undefined) this.field = field;
  }
}

/** Where the list is kept: the fragment's own settings. */
const own = () => settings.of(S3);

function isConnection(value: unknown): value is S3ConnectionSettings {
  const c = value as Record<string, unknown> | null;
  return (
    !!c &&
    typeof c === "object" &&
    typeof c.id === "string" &&
    CONNECTION_ID_PATTERN.test(c.id) &&
    typeof c.title === "string" &&
    typeof c.endpoint === "string" &&
    typeof c.region === "string" &&
    typeof c.bucket === "string" &&
    typeof c.accessKeyId === "string"
  );
}

/** The list in a setting's text; whatever is not a connection is left out. */
export function parseConnections(text: unknown): S3ConnectionSettings[] {
  if (typeof text !== "string") return [];
  try {
    const list = JSON.parse(text) as unknown;
    return Array.isArray(list)
      ? list.filter(isConnection).map((c) => ({ ...c, pathStyle: c.pathStyle !== false }))
      : [];
  } catch {
    return [];
  }
}

/** The connections, in the order they were added. */
export function readConnections(): S3ConnectionSettings[] {
  try {
    return parseConnections(own().get("connections"));
  } catch {
    return [];
  }
}

async function writeConnections(list: readonly S3ConnectionSettings[]): Promise<void> {
  await own().set("connections", JSON.stringify(list));
}

/** Called on every change of the list. Returns a disposer. */
export function observeConnections(listener: () => void): () => void {
  try {
    let last = JSON.stringify(readConnections());
    return own().observe(() => {
      const next = JSON.stringify(readConnections());
      if (next === last) return;
      last = next;
      listener();
    });
  } catch {
    return () => {};
  }
}

/** A connection's id from its title: lower-case words joined by dashes, unique among `taken`. */
export function idFromTitle(title: string, taken: ReadonlySet<string>): string {
  const base =
    title
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "storage";
  const start = /^[a-z0-9]/.test(base) ? base : `s-${base}`;
  let id = start;
  for (let n = 2; taken.has(id); n++) id = `${start}-${n}`;
  return id;
}

/** The input checked and trimmed into a connection (the id given, or made from the title). */
export function connectionOf(
  input: ConnectionInput,
  taken: ReadonlySet<string> = new Set(),
): S3ConnectionSettings {
  const text = (field: keyof ConnectionInput) => {
    const value = input[field];
    return typeof value === "string" ? value.trim() : "";
  };
  const required = (field: keyof ConnectionInput, english: string) => {
    const value = text(field);
    if (!value) throw new ConnectionError(t(`error.required.${field}`, {}, english), field);
    return value;
  };
  const title = required("title", "Enter a name for the storage.");
  const endpoint = required("endpoint", "Enter the endpoint URL.");
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new ConnectionError(
      t("error.endpoint", {}, "The endpoint must be an http:// or https:// URL."),
      "endpoint",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new ConnectionError(
      t("error.endpoint", {}, "The endpoint must be an http:// or https:// URL."),
      "endpoint",
    );
  const region = required("region", "Enter the region (us-east-1 when the store has none).");
  const bucket = required("bucket", "Enter the bucket.");
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket))
    throw new ConnectionError(
      t(
        "error.bucket",
        {},
        "A bucket name has 3 to 63 lower-case letters, digits, dots and dashes.",
      ),
      "bucket",
    );
  const accessKeyId = required("accessKeyId", "Enter the access key ID.");
  const id = text("id") || idFromTitle(title, taken);
  if (!CONNECTION_ID_PATTERN.test(id))
    throw new ConnectionError(
      t("error.id", {}, "An id has lower-case letters, digits and dashes (at most 40)."),
      "id",
    );
  const prefix = text("prefix").replace(/^\/+|\/+$/g, "");
  return {
    id,
    title,
    endpoint: endpoint.replace(/\/+$/, ""),
    region,
    bucket,
    ...(prefix ? { prefix } : {}),
    pathStyle: input.pathStyle !== false,
    accessKeyId,
  };
}

/** The scope to write the secrets with: the one given (the category view's), else the host's. */
function scopeOf(scope: S3SecretScope | undefined): S3SecretScope {
  const found = scope ?? hostSecrets();
  if (!found)
    throw new ConnectionError(
      t("error.no-vault-access", {}, "This app gives the S3 fragment no access to the vault."),
    );
  const { status } = found.state();
  if (status === "locked")
    throw new ConnectionError(t("error.locked", {}, "Unlock the vault first: it keeps the key."));
  if (status === "absent")
    throw new ConnectionError(
      t("error.absent", {}, "Create the vault first (Settings, Secrets): it keeps the key."),
    );
  if (status !== "unlocked")
    throw new ConnectionError(t("error.corrupt", {}, "The vault cannot be read."));
  return found;
}

/** Endpoint, as one URL names it (`HTTP://Host:9000/` and `http://host:9000` alike). */
function endpointKey(endpoint: string): string {
  try {
    return new URL(endpoint).href.replace(/\/+$/, "");
  } catch {
    return endpoint.trim().toLowerCase().replace(/\/+$/, "");
  }
}

/** Whether one prefix lies in the other (or both are the bucket's root): the same keys seen twice. */
function prefixesOverlap(a: string, b: string): boolean {
  return !a || !b || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/**
 * Refuse a storage whose keys another storage already sees (same endpoint and bucket, a prefix in
 * or around the other's): copies, moves and Replace between two such mounts would act on one object
 * through two names and lose it (statewalker/statewalker-platform#152).
 */
function refuseOverlap(
  connection: S3ConnectionSettings,
  others: readonly S3ConnectionSettings[],
): void {
  const other = others.find(
    (c) =>
      c.id !== connection.id &&
      c.bucket === connection.bucket &&
      endpointKey(c.endpoint) === endpointKey(connection.endpoint) &&
      prefixesOverlap(c.prefix ?? "", connection.prefix ?? ""),
  );
  if (other)
    throw new ConnectionError(
      t(
        "error.overlaps",
        { title: other.title },
        "This storage overlaps “{title}”: the same bucket, and one folder holds the other.",
      ),
      "prefix",
    );
}

/** Add a connection: its secret into the vault, then its entry into the settings. */
export async function addConnection(
  input: ConnectionInput,
  scope?: S3SecretScope,
): Promise<S3ConnectionSettings> {
  const list = readConnections();
  const taken = new Set(list.map((c) => c.id));
  const connection = connectionOf(input, taken);
  if (input.id !== undefined && taken.has(connection.id))
    throw new ConnectionError(
      t("error.exists", { id: connection.id }, "A storage with the id {id} exists already."),
      "id",
    );
  refuseOverlap(connection, list);
  const secretAccessKey = input.secretAccessKey?.trim() ?? "";
  if (!secretAccessKey)
    throw new ConnectionError(
      t("error.required.secretAccessKey", {}, "Enter the secret access key."),
      "secretAccessKey",
    );
  const secrets = scopeOf(scope);
  await secrets.put(
    secretNameOf(connection.id),
    JSON.stringify(secretOf(connection, secretAccessKey)),
  );
  await writeConnections([...list, connection]);
  return connection;
}

/**
 * Change a connection. Without a new secret key only the title may change: a stored key is never
 * pointed at another endpoint, bucket or prefix (the secret holds them, and is never read back).
 */
export async function updateConnection(
  input: ConnectionInput & { readonly id: string },
  scope?: S3SecretScope,
): Promise<S3ConnectionSettings> {
  const list = readConnections();
  const index = list.findIndex((c) => c.id === input.id);
  const old = list[index];
  if (!old)
    throw new ConnectionError(
      t("error.unknown", { id: input.id }, "No storage has the id {id}."),
      "id",
    );
  const connection = connectionOf(input);
  refuseOverlap(connection, list);
  const secretAccessKey = input.secretAccessKey?.trim() ?? "";
  if (secretAccessKey) {
    await scopeOf(scope).put(
      secretNameOf(connection.id),
      JSON.stringify(secretOf(connection, secretAccessKey)),
    );
  } else {
    const changed = SECRET_FIELDS.filter(
      (field) => (old[field] ?? "") !== (connection[field] ?? ""),
    );
    if (changed.length)
      throw new ConnectionError(
        t(
          "error.key-again",
          {},
          "Enter the secret access key again: the endpoint, region, bucket, prefix or access key changed.",
        ),
        "secretAccessKey",
      );
  }
  const next = [...list];
  next[index] = connection;
  await writeConnections(next);
  return connection;
}

/** Remove a connection: its secret from the vault, then its entry from the settings. */
export async function removeConnection(id: string, scope?: S3SecretScope): Promise<boolean> {
  const list = readConnections();
  if (!list.some((c) => c.id === id)) return false;
  await scopeOf(scope).delete(secretNameOf(id));
  await writeConnections(list.filter((c) => c.id !== id));
  return true;
}
