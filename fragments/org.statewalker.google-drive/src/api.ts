// The Google Drive fragment's public contract: its id, and the storage spec its mounts have.

import type { FilesSpec } from "@statewalker/core.sdk";

export const ID = "org.statewalker.google-drive";

/** The files backend `./backend` registers. */
export const BACKEND = "google-drive";

/** A folder of Google Drive, as a mount's storage names it. */
export interface GoogleDriveSpec extends FilesSpec {
  backend: typeof BACKEND;
  /** The folder's id; "" for the whole of My Drive. */
  folder?: string;
  /** Google's credentials file (JSON): a `vault:` reference where it is stored. */
  secret: string;
}
