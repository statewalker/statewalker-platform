// The client half of the S3 fragment: what its extensions reference (fragment.client.jsonc). The
// mount source the files fragment mounts (`s3Mounts`), the Storages settings view
// (`S3ConnectionsView`), the connection commands, and `bindHost`, through which the host gives it
// its own write-only secrets scope (host.ts). React, the client API and shadcn come from the
// shell's import map; the AWS SDK is in the server half only.
export * from "./commands.js";
export { bindHost } from "./host.js";
export { s3Mounts } from "./mounts.js";
export { S3ConnectionsView } from "./view.js";
