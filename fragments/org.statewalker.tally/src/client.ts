// The tally fragment's client half (statewalker-platform#342): what its view's tab says in the platform's page,
// its title (the view's own, translated by the server half) and its icon. The view itself is
// drawn from its A2UI surface.
import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { TALLY_VIEW } from "./api.js";

export function activate(renderer: ClientRenderer): void {
  renderer.surface?.({
    match: TALLY_VIEW,
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Tally"),
    icon: "check",
  });
}
