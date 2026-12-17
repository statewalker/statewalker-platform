// The notes-export fragment's client half (statewalker-root#831): the page names no fragment's
// views (#836), so this tells it the Exports view's tab: the title the view object gives in the
// interface language, its icon, and that it opens with the editors.

import type { ClientRenderer } from "@statewalker/core.kernel/client";
import { EXPORTS_VIEW } from "./api.js";

export function activate(renderer: ClientRenderer): void {
  renderer.surface?.({
    match: EXPORTS_VIEW,
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Exports"),
    icon: "download",
    zone: "main",
  });
}
