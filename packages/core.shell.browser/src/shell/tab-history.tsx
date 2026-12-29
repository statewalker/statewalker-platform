// Back and Forward of a file's tab (tabs.ts): what the tab showed before, and what Back left.

import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useSyncExternalStore } from "react";
import { notifyError } from "../connection/index.js";
import { pageTabs } from "./page-tabs.js";
import { useT } from "./workbench.js";

export const BACK_KEY = "Ctrl+Alt+ArrowLeft";
export const FORWARD_KEY = "Ctrl+Alt+ArrowRight";

/** Goes back or forward in the tab `id`; a file that is no more is said in a notification. */
export const goIn = (id: string, way: "back" | "forward") =>
  void pageTabs.go(id, way).catch(notifyError);

/** The two buttons, for the tab `id`; nothing for a view that is no file's tab. */
export function TabHistory({
  id,
  leave,
}: {
  id: string | undefined;
  /** What Back does when the tab showed nothing before. */
  leave?: (() => void) | undefined;
}) {
  const t = useT();
  const tab = useSyncExternalStore(pageTabs.subscribe, () => pageTabs.get(id));
  if (!tab) return null;
  const button = (way: "back" | "forward", label: string) => (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={label}
      title={label}
      disabled={!tab[way].length && !(way === "back" && leave)}
      onClick={() => (way === "back" && !tab.back.length && leave ? leave() : goIn(tab.id, way))}
    >
      <Icon name={way === "back" ? "arrow-left" : "arrow-right"} />
    </Button>
  );
  return (
    <div className="flex h-full shrink-0 items-center px-1">
      {button("back", t("tab.back", "Back"))}
      {button("forward", t("tab.forward", "Forward"))}
    </div>
  );
}
