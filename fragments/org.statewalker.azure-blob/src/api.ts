// The Azure Blob Storage fragment's public contract: its id, and the storage spec its mounts have.

import type { FilesSpec } from "@statewalker/core.sdk";

export const ID = "org.statewalker.azure-blob";

/** The files backend `./backend` registers. */
export const BACKEND = "azure-blob";

/** A container of Azure Blob Storage, as a mount's storage names it. */
export interface AzureBlobSpec extends FilesSpec {
  backend: typeof BACKEND;
  /** The storage account's name. */
  account: string;
  container: string;
  /** A folder in the container ("team/docs"), or "". */
  prefix?: string;
  /** The Blob service's address, where it isn't the account's own at Azure. */
  endpoint?: string;
  /** An account key or a shared access signature: a `vault:` reference where it is stored. */
  secret: string;
}
