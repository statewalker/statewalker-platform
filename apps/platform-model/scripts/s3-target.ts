// PROTOTYPE: the S3 bucket the scenario's step 15 uses: `S3_TEST_ENDPOINT` (default a local
// RustFS, `docker run -d --name rustfs -p 9000:9000 rustfs/rustfs`), its keys
// `S3_TEST_ACCESS_KEY` / `S3_TEST_SECRET_KEY` (RustFS's `rustfsadmin`), the bucket
// `platform-model` (made if missing), a prefix per run. Undefined when no endpoint answers: the
// step is skipped. Source: statewalker-platform apps/files tests/s3-support.ts.

import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutBucketCorsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { S3Target } from "./scenario.ts";

export async function s3Target(host: string): Promise<S3Target | undefined> {
  const endpoint = process.env.S3_TEST_ENDPOINT ?? "http://127.0.0.1:9000";
  const accessKeyId = process.env.S3_TEST_ACCESS_KEY ?? "rustfsadmin";
  const secretAccessKey = process.env.S3_TEST_SECRET_KEY ?? "rustfsadmin";
  const bucket = "platform-model";
  const client = new S3Client({
    endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket })).catch(async () => {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    });
    // A page's Worker (CellB in a tab) calls the bucket from the page's origin.
    await client
      .send(
        new PutBucketCorsCommand({
          Bucket: bucket,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: ["*"],
                AllowedMethods: ["GET", "PUT", "POST", "DELETE", "HEAD"],
                AllowedHeaders: ["*"],
                ExposeHeaders: ["ETag"],
              },
            ],
          },
        }),
      )
      .catch(() => {});
  } catch (e) {
    console.log(`(no S3 at ${endpoint}: ${(e as Error).name}; step 15 skipped)`);
    return undefined;
  }
  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    prefix: `${host}-${Date.now()}`,
    async object(key) {
      try {
        const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return await out.Body?.transformToString();
      } catch {
        return undefined;
      }
    },
  };
}
