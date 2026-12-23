// The CamelRun view (spike, statewalker/statewalker-root#1065): the application's state, address,
// Start and Stop, and a conversation with one of its agents. CamelRun has no pages of its own.

import type { ApplicationStatus } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Badge, Button, Input } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type FormEvent, useState } from "react";
import { CAMELRUN_PANEL, type CamelRunTurn, CamelRunView } from "../src/api.js";

export function CamelRunPanel({ client, surfaceId }: ComponentProps) {
  const { status, turns = [] } = useModel(client, surfaceId) as {
    status?: ApplicationStatus | null;
    turns?: CamelRunTurn[];
  };
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState("");
  if (status === undefined) return null;
  if (status === null)
    return (
      <Alert variant="destructive" className="m-2">
        <AlertDescription>This host runs no external applications.</AlertDescription>
      </Alert>
    );
  const act = async (action: string, params: Record<string, unknown> = {}) => {
    setBusy(true);
    try {
      await runOn(client, surfaceId, action, params);
    } finally {
      setBusy(false);
    }
  };
  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    await act("ask", { prompt });
    setPrompt("");
  };
  const running = status.state === "running";
  return (
    <div className="flex flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={running ? "default" : "secondary"} data-camelrun="state">
          {status.state}
        </Badge>
        <span className="text-muted-foreground">{status.origin}</span>
        {running ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act("stop")}>
            Stop
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => act("start")}>
            {busy ? "Starting…" : "Start"}
          </Button>
        )}
      </div>
      {status.error ? (
        <Alert variant="destructive">
          <AlertDescription>{status.error}</AlertDescription>
        </Alert>
      ) : null}
      {turns.map((turn, i) => (
        <div key={i} className="rounded-md border p-2 text-sm" data-camelrun="turn">
          {turn.answer || turn.status}
        </div>
      ))}
      {running ? (
        <form onSubmit={ask} className="flex gap-2">
          <Input
            aria-label="Ask the agent"
            placeholder="Ask the agent"
            value={prompt}
            disabled={busy}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <Button type="submit" disabled={busy}>
            Ask
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(CAMELRUN_PANEL, CamelRunPanel);
  renderer.surface?.({ match: CamelRunView.id, embeds: true });
}
