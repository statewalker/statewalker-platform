// Google Drive as a kind of storage (org.statewalker.google-drive): what its form asks (./storage-type.ts), offered where the
// host has its backend (./backend.ts). The mounts, their form and their secrets are system.files's.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { StorageTypes } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { storageType } from "./storage-type.js";

export default defineFragment({
  id: ID,
  title: "Google Drive",
  requires: [L10n],
  contributes: [provide(StorageTypes, { level: "workspace", create: () => storageType })],
});
