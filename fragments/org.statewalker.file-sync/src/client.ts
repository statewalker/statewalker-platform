// The file-sync fragment's client half: what its view's tab says in the platform's page, its title
// (the view's own, translated by the server half) and its icon. The view itself is drawn from its
// A2UI surface.
import type { ClientRenderer } from "@statewalker/core.kernel/client";

export function activate(renderer: ClientRenderer): void {
  renderer.surface?.({
    match: (id) => id === "file-sync" || id.startsWith("file-sync-"),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "File sync"),
    icon: "refresh-cw",
  });
}
