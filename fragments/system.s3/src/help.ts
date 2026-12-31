// What the help says of S3 buckets: how one is connected, and the rule it needs for a page. English
// here; the other languages are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const s3Help: HelpContribution = {
  topics: [
    {
      id: "bucket",
      group: "files",
      title: "Connect an S3 bucket",
      text: `File › Mount Storage… asks for the bucket, its address and its keys, and says what is wrong when it does not answer.

When this application runs in your browser, the bucket must also allow the page's address. This is its **CORS** rule. In the settings of the bucket, paste this rule and put the address of this page in place of \`https://files.example.com\`:

\`\`\`json
[
  {
    "AllowedOrigins": ["https://files.example.com"],
    "AllowedMethods": ["GET", "PUT", "POST", "DELETE", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Range", "Last-Modified"]
  }
]
\`\`\`

Give the keys of an account that may only use this bucket.`,
      keywords: ["cors", "aws", "minio", "r2", "cloud", "storage", "network error", "no answer"],
      related: ["system.explorer/storages"],
    },
  ],
};
