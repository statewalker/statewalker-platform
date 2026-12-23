// The Matrix launcher's client half (statewalker/statewalker-root#1039): the Matrix view's panel,
// drawn with the shadcn kit (@statewalker/core.ui.view-shadcn). It asks the homeserver whether it
// answers (`GET <homeserver>/_matrix/client/versions`, which matrix-workers serves to any origin),
// and then frames the Matrix client on the client's own origin; when nothing answers, it says so
// and names the command that starts it. Retry reads the settings again and asks again.

import type { ApplicationStatus } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Badge, Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { MATRIX_PANEL, MATRIX_VIEW } from "../src/api.js";

interface Model {
  /** The homeserver the fragment itself manages, on a host that runs applications (#1066). */
  application?: ApplicationStatus | null;
  labels?: Record<string, string>;
  client?: string;
  homeserver?: string;
  frame?: string;
  command?: string;
  checks?: number;
}

/** How the panel asks whether a homeserver answers; a test sets its own. */
export type Probe = (homeserver: string) => Promise<boolean>;

const fetchProbe: Probe = async (homeserver) => {
  try {
    const r = await fetch(`${homeserver}/_matrix/client/versions`, {
      signal: AbortSignal.timeout(5_000),
    });
    return r.ok;
  } catch {
    return false;
  }
};
let probe: Probe = fetchProbe;

export function setProbe(p: Probe | undefined): void {
  probe = p ?? fetchProbe;
}

/** What the framed client may do: matrix-js-sdk needs scripts and its own origin's storage. */
export const FRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups";

const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};

const fill = (text: string, params: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (all, k: string) => params[k] ?? all);

export function MatrixPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t = (key: string, english: string, params: Record<string, string> = {}) =>
    fill(l[key] ?? english, params);
  // "checking", "up" or "down"; with no homeserver set nothing is asked (the client's own origin)
  const [state, setState] = useState<"checking" | "up" | "down">("checking");
  const hs = m.homeserver ?? "";
  const [page, setPage] = useState<"client" | "admin">("client");
  const [busy, setBusy] = useState(false);
  const own = m.application && m.application.origin === hs ? m.application : undefined;
  const ownState = own?.state;

  useEffect(() => {
    if (m.frame === undefined || (ownState && ownState !== "running")) return;
    if (!hs) {
      setState("up");
      return;
    }
    let live = true;
    setState("checking");
    void probe(hs).then((ok) => live && setState(ok ? "up" : "down"));
    return () => {
      live = false;
    };
  }, [hs, m.frame, m.checks, ownState]);

  const retry = () => runOn(client, surfaceId, "refresh", {});
  if (m.frame === undefined) return null;
  const act = (action: string) => async () => {
    setBusy(true);
    try {
      await runOn(client, surfaceId, action, {});
    } finally {
      setBusy(false);
    }
  };
  const admin = own?.frames.admin;
  const manager = own ? (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <Badge variant={ownState === "running" ? "default" : "secondary"} data-matrix="state">
        {ownState}
      </Badge>
      {ownState === "running" ? (
        <>
          <Button size="sm" variant="outline" disabled={busy} onClick={act("stop")}>
            Stop
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPage(page === "admin" ? "client" : "admin")}
          >
            {page === "admin" ? "Chat" : "Administration"}
          </Button>
        </>
      ) : (
        <Button size="sm" disabled={busy} onClick={act("start")}>
          {busy ? "Starting…" : "Start"}
        </Button>
      )}
      {own.error ? <span className="text-destructive">{own.error}</span> : null}
    </div>
  ) : null;
  if (own && ownState !== "running")
    return (
      <div className="flex flex-col gap-2 p-2">
        {manager}
        <p className="text-muted-foreground text-sm">{own.origin}</p>
      </div>
    );
  if (own && admin && page === "admin")
    return (
      <div className="flex h-[calc(100vh-7rem)] flex-col gap-2 p-2">
        {manager}
        <iframe
          title="Matrix administration"
          src={admin.url}
          sandbox={admin.sandbox}
          allow={admin.allow}
          className="min-h-0 w-full flex-1 rounded-md border bg-background"
        />
      </div>
    );
  return (
    <div className={`flex ${own ? "h-[calc(100vh-7rem)]" : "h-full"} flex-col gap-2 p-2`}>
      {manager}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {/* the framed page's origin, always shown: the frame is whatever the setting names */}
        <span className="text-muted-foreground" data-matrix="origin">
          {originOf(m.frame || m.client || "")}
          {hs ? ` → ${hs}` : ""}
        </span>
        <Button size="sm" variant="outline" onClick={retry}>
          {t("retry", "Retry")}
        </Button>
        {m.frame && state === "up" ? (
          <Button size="sm" variant="ghost" asChild>
            <a href={m.frame} target="_blank" rel="noreferrer">
              {t("open", "Open in a new tab")}
            </a>
          </Button>
        ) : null}
      </div>
      {!m.frame ? (
        <Alert variant="destructive">
          <AlertDescription>
            {t("badclient", "The client setting is not an http(s) address: {client}", {
              client: m.client ?? "",
            })}
          </AlertDescription>
        </Alert>
      ) : state === "down" ? (
        <Alert variant="destructive" data-matrix="down">
          <AlertDescription>
            {t("down", "No Matrix homeserver answers at {homeserver}.", { homeserver: hs })}{" "}
            {t("start", "Start it with {command} in cellb.dev's apps/matrix, then press Retry.", {
              command: m.command ?? "pnpm matrix node",
            })}
          </AlertDescription>
        </Alert>
      ) : state === "checking" ? (
        <p className="text-muted-foreground text-sm">
          {t("checking", "Looking for the Matrix homeserver…")}
        </p>
      ) : (
        <>
          {!hs ? (
            <p className="text-muted-foreground text-sm">
              {t(
                "nohomeserver",
                "No homeserver set: the client uses its own origin (the browser installation; keep its host tab open).",
              )}
            </p>
          ) : null}
          <iframe
            title="Matrix"
            src={m.frame}
            // a page a setting names: it runs its scripts, forms and popups on its own origin, but
            // never navigates the workbench (no allow-top-navigation)
            sandbox={FRAME_SANDBOX}
            className="min-h-0 w-full flex-1 rounded-md border bg-background"
          />
        </>
      )}
    </div>
  );
}

/** Registers the Matrix view's panel. Its tab (title and icon) is the view type's. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(MATRIX_PANEL, MatrixPanel);
  renderer.surface?.({ match: MATRIX_VIEW, embeds: true });
}
