// rustfs for the S3 tests (statewalker/statewalker-root#611): the endpoint `S3_TEST_ENDPOINT`
// (default the local rustfs), its admin key, and buckets made per test file. Tests that need it
// skip when it does not answer (CI has none).
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";

export const S3_ENDPOINT = process.env.S3_TEST_ENDPOINT ?? "http://127.0.0.1:9000";
export const S3_ACCESS_KEY = process.env.S3_TEST_ACCESS_KEY ?? "rustfsadmin";
export const S3_SECRET_KEY = process.env.S3_TEST_SECRET_KEY ?? "rustfsadmin";
export const S3_REGION = "us-east-1";

/** Whether the S3 endpoint answers at all (any HTTP status). */
export async function s3Available(): Promise<boolean> {
  try {
    await fetch(S3_ENDPOINT, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

export function adminClient(): S3Client {
  return new S3Client({
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    forcePathStyle: true,
    credentials: { accessKeyId: S3_ACCESS_KEY, secretAccessKey: S3_SECRET_KEY },
  });
}

/** A fresh, empty bucket named `<base>-<random>`. */
export async function freshBucket(base: string): Promise<string> {
  const bucket = `${base}-${Math.random().toString(36).slice(2, 10)}`;
  await adminClient().send(new CreateBucketCommand({ Bucket: bucket }));
  return bucket;
}

/** The keys under `prefix` in `bucket`, sorted. */
export async function keysIn(bucket: string, prefix = ""): Promise<string[]> {
  const out = await adminClient().send(
    new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }),
  );
  return (out.Contents ?? []).map((o) => o.Key ?? "").sort();
}

/** An object's text, or undefined when it is missing. */
export async function objectText(bucket: string, key: string): Promise<string | undefined> {
  try {
    const out = await adminClient().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return await out.Body?.transformToString();
  } catch {
    return undefined;
  }
}

/** Empty a bucket (best effort). */
export async function emptyBucket(bucket: string): Promise<void> {
  const keys = await keysIn(bucket).catch(() => []);
  if (keys.length === 0) return;
  await adminClient().send(
    new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }),
  );
}
