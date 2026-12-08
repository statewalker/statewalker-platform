// An S3 connection as both halves of the S3 fragment see it. The settings (system.settings, the
// fragment's `connections` value) hold what the user sees, without the secret key; the vault holds
// one secret per connection, `S3_CONNECTION_<ID>`, the whole connection as JSON with the secret key.
// The server half trusts only that secret: a request can never point a stored key elsewhere.

/** The secret family the fragment declares (system.profile's `secrets` point). */
export const SECRET_FAMILY = "S3_CONNECTION";

/** A connection's id: lowercase letters, digits and dashes, at most 40 characters. */
export const CONNECTION_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A connection as the settings keep it: no secret. */
export interface S3ConnectionSettings {
  readonly id: string;
  readonly title: string;
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly prefix?: string;
  readonly pathStyle: boolean;
  readonly accessKeyId: string;
}

/** A connection as the vault keeps it, in the secret `S3_CONNECTION_<ID>`. */
export interface S3ConnectionSecret {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly prefix: string;
  readonly pathStyle: boolean;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** The secret holding connection `id`: `S3_CONNECTION_<ID>` (`-` as `_`). */
export function secretNameOf(id: string): string {
  if (!CONNECTION_ID_PATTERN.test(id))
    throw new Error(`not a connection id: ${JSON.stringify(id)}`);
  return `${SECRET_FAMILY}_${id.toUpperCase().replaceAll("-", "_")}`;
}

/** The connection id a secret name holds, or undefined when it is no connection's. */
export function connectionIdOf(name: string): string | undefined {
  const prefix = `${SECRET_FAMILY}_`;
  if (!name.startsWith(prefix)) return undefined;
  const id = name.slice(prefix.length).toLowerCase().replaceAll("_", "-");
  return CONNECTION_ID_PATTERN.test(id) ? id : undefined;
}

/** The fields the secret holds, besides the key: changing one needs the secret key again. */
export const SECRET_FIELDS = [
  "endpoint",
  "region",
  "bucket",
  "prefix",
  "pathStyle",
  "accessKeyId",
] as const;

/** A connection's secret, from its settings and its secret key. */
export function secretOf(
  connection: S3ConnectionSettings,
  secretAccessKey: string,
): S3ConnectionSecret {
  return {
    endpoint: connection.endpoint,
    region: connection.region,
    bucket: connection.bucket,
    prefix: connection.prefix ?? "",
    pathStyle: connection.pathStyle,
    accessKeyId: connection.accessKeyId,
    secretAccessKey,
  };
}

const isString = (value: unknown): value is string => typeof value === "string";

/** A secret's JSON read back (server half); throws when it is not one. */
export function parseSecret(text: string): S3ConnectionSecret {
  const value = JSON.parse(text) as Record<string, unknown>;
  if (
    !value ||
    typeof value !== "object" ||
    !isString(value.endpoint) ||
    !isString(value.region) ||
    !isString(value.bucket) ||
    !isString(value.accessKeyId) ||
    !isString(value.secretAccessKey)
  )
    throw new Error("not an S3 connection: endpoint, region, bucket and keys are needed");
  return {
    endpoint: value.endpoint,
    region: value.region,
    bucket: value.bucket,
    prefix: isString(value.prefix) ? value.prefix : "",
    pathStyle: value.pathStyle !== false,
    accessKeyId: value.accessKeyId,
    secretAccessKey: value.secretAccessKey,
  };
}
