// The S3 fragment's client half (statewalker/statewalker-root#836): what its storages page's tab
// says in the platform's page. Its views are drawn by the page's own components. It also carries
// the old apps/files' data in a browser into the files application (./files-app-data.ts), which
// that application's page runs once it starts (statewalker-platform#338).
import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { STORAGES_VIEW } from "./api.js";

export * from "./files-app-data.js";

export function activate(renderer: ClientRenderer): void {
  renderer.surface?.({
    match: STORAGES_VIEW,
    title: ["panel.storages", "S3 Storages"],
    icon: "cloud",
  });
}
