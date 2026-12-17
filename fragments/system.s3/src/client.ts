// The S3 fragment's client half (statewalker/statewalker-root#836): what its storages page's tab
// says in the platform's page. Its views are drawn by the page's own components.
import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { STORAGES_VIEW } from "./api.js";

export function activate(renderer: ClientRenderer): void {
  renderer.surface?.({
    match: STORAGES_VIEW,
    title: ["panel.storages", "S3 Storages"],
    icon: "cloud",
  });
}
