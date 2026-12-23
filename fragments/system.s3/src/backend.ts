// PROTOTYPE: the "s3" files backend (`@statewalker/system.s3/backend`; importing it registers the
// backend, which an application's host entries do, src/hosts/backends.ts): a bucket (under an optional key prefix) of
// S3 or an S3-compatible store (AWS, MinIO, RustFS, R2) as a real FilesApi,
// @statewalker/webrun-files-s3's S3FilesApi over @aws-sdk/client-s3.
//
//   { backend: "s3", s3: { endpoint, region, bucket, prefix, pathStyle, accessKeyId, secretAccessKey } }
//
// Source: statewalker-platform apps/files fragments/system.s3/server/handler.ts (`s3ClientOf`, the
// `S3Files` subclass, `describe`). Dropped: the server half as an HTTP service and the vault's
// `S3_CONNECTION_<ID>` secrets (docs/platform-notes.md §14): here the connection travels in the project's
// storage spec, inside the app runtime and the files fragment's instance only.

import { S3Client } from "@aws-sdk/client-s3";
import { type FilesBackend, registerFilesBackend } from "@statewalker/core.sdk/files";
import { S3FilesApi } from "@statewalker/webrun-files-s3";
import { installDomParser } from "./dom-parser.js";

export { installDomParser };

import type { S3Connection } from "./api.js";

/** S3FilesApi, except that a write of no chunks creates an empty file, as every other FilesApi
 * does (S3FilesApi sends no request then): New File writes no bytes. And a listing that fails says
 * S3's error code, not its message alone: a storage that worked when it was opened can fail later
 * (its key revoked, its network gone), and ./reasons.ts tells why by the code. */
class S3Files extends S3FilesApi {
  override async *list(
    path: string,
    options?: Parameters<S3FilesApi["list"]>[1],
  ): ReturnType<S3FilesApi["list"]> {
    try {
      yield* super.list(path, options);
    } catch (error) {
      throw new Error(describeS3Error(error), { cause: error });
    }
  }

  override write(
    path: string,
    content: Parameters<S3FilesApi["write"]>[1],
  ): ReturnType<S3FilesApi["write"]> {
    async function* atLeastOne() {
      let any = false;
      for await (const chunk of content) {
        any = true;
        yield chunk;
      }
      if (!any) yield new Uint8Array(0);
    }
    return super.write(path, atLeastOne());
  }
}

/** An S3 error as one line: its name, HTTP status and message, or its code when it has no message
 * (Node's AggregateError, for a host with several addresses of which none answers). */
export function describeS3Error(error: unknown): string {
  if (error instanceof Error) {
    const { $metadata, code } = error as {
      $metadata?: { httpStatusCode?: number };
      code?: unknown;
    };
    const status = $metadata?.httpStatusCode;
    const message =
      error.message && error.message !== "UnknownError"
        ? error.message
        : typeof code === "string"
          ? code
          : "";
    return [error.name, status ? `(HTTP ${status})` : "", message].filter(Boolean).join(" ");
  }
  return String(error);
}

/** The "s3" backend's opener: a bucket's FilesApi from a project's storage spec (`{ backend: "s3",
 * s3: S3Connection }`), checked by one listing. Exported by name so a host can register it from a
 * declaration (`bindings.backends`, ADR fragment-declaration-api, amended 2026-12-21); importing
 * the module registers it as well, until the hosts read that declaration. */
export const openS3: FilesBackend = async (spec) => {
  const s3 = spec.s3 as S3Connection | undefined;
  if (!s3) throw new Error('The "s3" backend needs a connection ({ s3: { endpoint, bucket, … } })');
  // A browser's Worker (CellB in a tab) and workerd have no DOMParser; the SDK's XML parser needs one.
  installDomParser();
  const client = new S3Client({
    endpoint: s3.endpoint,
    region: s3.region || "us-east-1",
    forcePathStyle: s3.pathStyle !== false,
    credentials: { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey },
    // Checksums only where the operation requires one: S3-compatible stores differ on the rest.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const prefix = (s3.prefix ?? "").replace(/^\/+|\/+$/g, "");
  const files = new S3Files({ client, bucket: s3.bucket, ...(prefix ? { prefix } : {}) });
  // Fail here, with S3's reason, rather than on the first listing.
  try {
    for await (const _ of files.list("/")) break;
  } catch (error) {
    // already in describeS3Error's words, by S3Files' `list`
    throw new Error(`S3 ${s3.bucket} at ${s3.endpoint}: ${(error as Error).message}`, {
      cause: error,
    });
  }
  return files;
};

registerFilesBackend("s3", openS3);
