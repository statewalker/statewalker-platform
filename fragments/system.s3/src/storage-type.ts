// S3 as a kind of storage the explorer mounts (system.files' `StorageTypes`): its form, the spec a
// connection is stored as, and why a bucket does not answer.

import { type FilesSpec, provide } from "@statewalker/core.sdk";
import { type StorageType, StorageTypes, type StorageValues } from "@statewalker/system.files/api";
import type { S3Connection } from "./api.js";
import { explain } from "./reasons.js";

export const S3_TYPE = "s3";

const text = (value: unknown) => String(value ?? "").trim();

/** The connection of a spec, as far as it says one: a mount may be declared without it. */
const connection = (spec: FilesSpec) => (spec.s3 ?? {}) as Partial<S3Connection>;

const type: StorageType = {
  id: S3_TYPE,
  title: "S3 Bucket",
  icon: "cloud",
  help: "A bucket of Amazon S3 or of a compatible store (MinIO, RustFS). The secret key is kept in your vault and is never shown again.",
  order: 40,
  backend: "s3",
  parameters: [
    {
      name: "endpoint",
      label: "Endpoint",
      placeholder: "https://s3.amazonaws.com",
      required: true,
      identity: true,
    },
    { name: "region", label: "Region", default: "us-east-1" },
    { name: "bucket", label: "Bucket", required: true, identity: true },
    { name: "prefix", label: "Folder in the bucket (optional)", identity: true },
    {
      name: "pathStyle",
      label: "Path-style addresses (MinIO, RustFS)",
      type: "checkbox",
      default: true,
    },
    { name: "accessKeyId", label: "Access key ID", required: true, identity: true },
    { name: "secretAccessKey", label: "Secret access key", type: "password", required: true },
  ],
  async validate({ endpoint }, ctx) {
    if (/^https?:\/\//.test(text(endpoint))) return undefined;
    return {
      name: "endpoint",
      message: await ctx.t("error.not-endpoint", "Not an endpoint URL: {endpoint}", { endpoint }),
    };
  },
  toSpec: (v) => ({
    backend: "s3",
    s3: {
      endpoint: text(v.endpoint).replace(/\/+$/, ""),
      region: text(v.region) || "us-east-1",
      bucket: text(v.bucket),
      prefix: text(v.prefix).replace(/^\/+|\/+$/g, ""),
      pathStyle: v.pathStyle !== false,
      accessKeyId: text(v.accessKeyId),
      secretAccessKey: String(v.secretAccessKey),
    } satisfies S3Connection,
  }),
  fromSpec(spec): StorageValues {
    const s3 = connection(spec);
    return {
      endpoint: s3.endpoint ?? "",
      region: s3.region ?? "us-east-1",
      bucket: s3.bucket ?? "",
      prefix: s3.prefix ?? "",
      pathStyle: s3.pathStyle !== false,
      accessKeyId: s3.accessKeyId ?? "",
      secretAccessKey: s3.secretAccessKey ?? "",
    };
  },
  describe(spec) {
    const { bucket, prefix, endpoint } = connection(spec);
    if (!bucket) return "s3";
    return `s3: ${bucket}${prefix ? `/${prefix}` : ""} @ ${endpoint}`;
  },
  explain: (ctx, spec, error) => explain(ctx, connection(spec) as S3Connection, error),
};

export const storageType = () => provide(StorageTypes, { level: "workspace", create: () => type });
