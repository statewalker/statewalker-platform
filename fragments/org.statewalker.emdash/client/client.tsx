// The EmDash view (spike, statewalker/statewalker-root#1062): the manager's line (the application's
// state, its address, Start and Stop) above EmDash's own admin, framed on the application's origin.

import type { ApplicationStatus } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Badge, Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useState } from "react";
import { EMDASH_PANEL, EmDashView } from "../src/api.js";

export function EmDashPanel({ client, surfaceId }: ComponentProps) {
  const { status } = useModel(client, surfaceId) as { status?: ApplicationStatus | null };
  const [busy, setBusy] = useState(false);
  if (status === undefined) return null;
  if (status === null)
    return (
      <Alert variant="destructive" className="m-2">
        <AlertDescription>This host runs no external applications.</AlertDescription>
      </Alert>
    );
  const act = (action: string) => async () => {
    setBusy(true);
    try {
      await runOn(client, surfaceId, action, {});
    } finally {
      setBusy(false);
    }
  };
  const admin = status.frames.admin;
  const running = status.state === "running";
  const lost = [...new Set(status.secrets.filter((s) => !s.given).map((s) => s.optional))].filter(
    Boolean,
  );
  return (
    <div className="flex h-[calc(100vh-7rem)] flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={running ? "default" : "secondary"} data-emdash="state">
          {status.state}
        </Badge>
        <span className="text-muted-foreground">{status.origin}</span>
        {running ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={act("stop")}>
            Stop
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={act("start")}>
            {busy ? "Starting…" : "Start"}
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={act("refresh")}>
          Refresh
        </Button>
        {running ? (
          <Button size="sm" variant="ghost" asChild>
            <a href={status.origin} target="_blank" rel="noreferrer">
              Open the site
            </a>
          </Button>
        ) : null}
        {lost.length ? (
          <span className="text-muted-foreground">Off without its keys: {lost.join(", ")}</span>
        ) : null}
      </div>
      {status.error ? (
        <Alert variant="destructive">
          <AlertDescription>{status.error}</AlertDescription>
        </Alert>
      ) : null}
      {running && admin ? (
        <iframe
          title="EmDash"
          src={admin.url}
          sandbox={admin.sandbox}
          allow={admin.allow}
          className="min-h-0 w-full flex-1 rounded-md border bg-background"
        />
      ) : null}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(EMDASH_PANEL, EmDashPanel);
  renderer.surface?.({ match: EmDashView.id, embeds: true });
}
