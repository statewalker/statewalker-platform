// Why a storage does not answer, in the words of who set it up: what S3 or the network said
// (`describeS3Error`'s line, wrapped by whoever carried it here) told apart by its error code, and
// said with what to change. What is not told apart is said as it came.

import type { StorageTexts } from "@statewalker/system.files/api";
import type { S3ConnectionInfo } from "./api.js";

type Reason = "keys" | "clock" | "bucket" | "denied" | "region" | "silent";

/** The first that matches says the reason: S3's error codes before the bare HTTP status. */
const REASONS: [Reason, RegExp][] = [
  ["keys", /\b(InvalidAccessKeyId|SignatureDoesNotMatch|InvalidSecurity|AuthFailure)\b/],
  ["clock", /\bRequestTimeTooSkewed\b/],
  ["bucket", /\bNoSuchBucket\b/],
  ["region", /\b(PermanentRedirect|AuthorizationHeaderMalformed|IllegalLocationConstraint\w*)\b/],
  ["denied", /\b(AccessDenied|Forbidden)\b|\(HTTP 403\)/],
  [
    "silent",
    /Failed to fetch|fetch failed|Load failed|NetworkError|Network connection lost|TimeoutError|\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH)\b/i,
  ],
];

export const reasonOf = (error: string): Reason | undefined =>
  REASONS.find(([, says]) => says.test(error))?.[0];

/** `error` of `connection`'s storage as a person reads it. */
export async function explain(
  ctx: StorageTexts,
  { bucket, endpoint }: Pick<S3ConnectionInfo, "bucket" | "endpoint">,
  error: string,
): Promise<string> {
  switch (reasonOf(error)) {
    case "keys":
      return ctx.t("reason.keys", "The access key ID or the secret access key is wrong.");
    case "clock":
      return ctx.t(
        "reason.clock",
        "The clock here is off by more than 15 minutes, so S3 refuses the request.",
      );
    case "bucket":
      return ctx.t("reason.bucket", "There is no bucket “{bucket}” at {endpoint}.", {
        bucket,
        endpoint,
      });
    case "region":
      return ctx.t("reason.region", "The bucket “{bucket}” is in another region.", { bucket });
    case "denied":
      return ctx.t("reason.denied", "This key may not list the bucket “{bucket}”.", { bucket });
    case "silent":
      return ctx.t(
        "reason.silent",
        "No answer from {endpoint}. Check the address. If this application runs in your browser, the bucket must also allow this page's address (CORS): Help › “Connect an S3 bucket” has the rule to copy.",
        { endpoint },
      );
    default:
      return error;
  }
}
