// How the page's connection to its runtime stands (the Group status prototype's pill and banner):
// quiet in the header while it is fine; while the server does not answer, what that means and Retry
// under it. The page draws both itself: a runtime that is away sends no view.

import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  cn,
  Icon,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@statewalker/core.ui.view-shadcn";
import { useSyncExternalStore } from "react";
import { type LinkState, type PageLink, pageLink } from "../connection/index.js";
import { useT } from "./workbench.js";

export const useLink = (link: PageLink = pageLink): LinkState =>
  useSyncExternalStore(link.subscribe, link.getSnapshot);

const DOT: Record<LinkState, string> = {
  connected: "bg-emerald-500",
  connecting: "bg-amber-500 animate-pulse",
  offline: "bg-destructive",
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

/** Under the header while the server does not answer. */
export function LinkBanner({ state, onRetry }: { state: LinkState; onRetry(): void }) {
  const t = useT();
  if (state !== "offline") return null;
  return (
    <Alert role="status" data-testid="link-offline" className="rounded-none border-x-0 border-t-0">
      <Icon name="alert" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1">
          {t(
            "link.offline.banner",
            "The server isn't answering. What you see may be out of date, and changes can't be saved until it is back. This page reconnects by itself.",
          )}
        </span>
        <Button size="sm" variant="outline" onClick={onRetry}>
          <Icon name="refresh-cw" plain />
          {t("link.retry", "Try again")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
