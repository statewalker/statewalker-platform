// The hello fragment's client half: the page names no fragment's views (statewalker-root#836), so
// this tells it the Hello view's tab: the title its view object gives in the interface language,
// its icon, and that it opens with the editors.

import type { ClientRenderer } from "@statewalker/core.a2ui";
import { HELLO_VIEW } from "./api.js";

export function activate(renderer: ClientRenderer): void {
  renderer.surface?.({
    match: HELLO_VIEW,
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Hello"),
    icon: "globe",
    zone: "main",
  });
}
