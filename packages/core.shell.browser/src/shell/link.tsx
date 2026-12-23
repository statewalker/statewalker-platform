// How the page's connection to its runtime stands (the Group status prototype's pill):
// quiet in the header while it is fine; while the server does not answer, a toast says what that
// means and offers Try again. The page raises it itself: a runtime that is away sends no notification.

import {
  Badge,
  cn,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  toast,
} from "@statewalker/core.ui.view-shadcn";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { type LinkState, type PageLink, pageLink } from "../connection/index.js";
import { useT } from "./workbench.js";

export const useLink = (link: PageLink = pageLink): LinkState =>
  useSyncExternalStore(link.subscribe, link.getSnapshot);

const DOT: Record<LinkState, string> = {
  connected: "bg-emerald-500",
  connecting: "bg-amber-500 animate-pulse",
  offline: "bg-destructive",
  ended: "bg-destructive",
};

/** "server · connected", what it means on hover. */
export function LinkBadge({ state }: { state: LinkState }) {
  const t = useT();
  const says = {
    connected: [t("link.connected", "connected"), t("link.connected.hint", "The server answers.")],
    connecting: [
      t("link.connecting", "connecting…"),
      t("link.connecting.hint", "The connection closed. The page is opening it again."),
    ],
    offline: [
      t("link.offline", "offline"),
      t("link.offline.hint", "The server isn't answering. The page keeps trying."),
    ],
    ended: [
      t("link.ended", "no access"),
      t("link.ended.hint", "You no longer have access to this workspace."),
    ],
  }[state];
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="secondary" data-link={state} className="gap-1.5">
            <span aria-hidden className={cn("size-2 rounded-full", DOT[state])} />
            {t("host.server", "server")} · {says[0]}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>{says[1]}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** A toast that stays while the server does not answer: what that means, and Try again. It goes
 * when the page is connected; closed by hand, it stays closed until the server is lost again. */
export function LinkToast({ state, onRetry }: { state: LinkState; onRetry(): void }) {
  const t = useT();
  // a new toast each time the server is lost: under an id of its own, one shown again while the
  // last is still leaving would leave with it
  const shown = useRef<string | number>(undefined);
  // raised when the state changes, not on each drawing (a closed toast would come back)
  useEffect(() => {
    if (state !== "offline" && state !== "connecting" && shown.current !== undefined) {
      toast.dismiss(shown.current);
      shown.current = undefined;
    }
    if (state !== "offline") return;
    shown.current = toast.warning(t("link.offline.title", "The server isn't answering"), {
      id: shown.current,
      description: t(
        "link.offline.text",
        "What you see may be out of date, and changes can't be saved until it is back. This page reconnects by itself.",
      ),
      duration: Number.POSITIVE_INFINITY,
      action: {
        label: t("link.retry", "Try again"),
        // Sonner closes a toast whose action is used: this one stays until the server answers
        onClick: (event) => {
          event.preventDefault();
          onRetry();
        },
      },
    });
  }, [state]);
  return null;
}
