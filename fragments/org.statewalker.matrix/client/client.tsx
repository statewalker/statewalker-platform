// The Matrix launcher's client half (statewalker/statewalker-root#1039): the Matrix view's panel,
// drawn with the shadcn kit (@statewalker/core.ui.view-shadcn). It asks the homeserver whether it
// answers (`GET <homeserver>/_matrix/client/versions`, which matrix-workers serves to any origin),
// and then frames the Matrix client on the client's own origin; when nothing answers, it says so
// and names the command that starts it. Retry reads the settings again and asks again.

import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { MATRIX_PANEL, MATRIX_VIEW } from "../src/api.js";

interface Model {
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

  useEffect(() => {
    if (m.frame === undefined) return;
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
  }, [hs, m.frame, m.checks]);

  const retry = () => runOn(client, surfaceId, "refresh", {});
  if (m.frame === undefined) return null;
  const settings = (
    <Button size="sm" variant="outline" onClick={() => runOn(client, surfaceId, "settings", {})}>
      {t("settings", "Open the settings")}
    </Button>
  );
  if (!m.client)
    return (
      <div className="flex max-w-prose flex-col items-start gap-3 p-3 text-sm">
        <p>
          {t(
            "unset",
            "Matrix is an open network for chats between people. To chat here, give the address of a Matrix client's page, and of your server, in the settings.",
          )}
        </p>
        {settings}
      </div>
    );
  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {/* the framed page's origin, always shown: the frame is whatever the setting names */}
        <span className="text-muted-foreground" data-matrix="origin">
          {originOf(m.frame || m.client || "")}
          {hs ? ` → ${hs}` : ""}
        </span>
        <Button size="sm" variant="outline" onClick={retry}>
          {t("retry", "Retry")}
        </Button>
        {m.frame && state !== "down" ? null : settings}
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
            {t(
              "badclient",
              "The address of the client in the settings is not a web address: {client}. One looks like https://chat.example.com",
              { client: m.client ?? "" },
            )}
          </AlertDescription>
        </Alert>
      ) : state === "down" ? (
        <Alert variant="destructive" data-matrix="down">
          <AlertDescription>
            {t("down", "No Matrix server answers at {homeserver}.", { homeserver: hs })}{" "}
            {/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(hs)
              ? // a developer's own
                t(
                  "start",
                  "Start it with {command} in cellb.dev's apps/matrix, then press Retry.",
                  {
                    command: m.command ?? "pnpm matrix node",
                  },
                )
              : t(
                  "check",
                  "Check its address in the settings, or ask whoever runs it whether it is on. Then press Retry.",
                )}
          </AlertDescription>
        </Alert>
      ) : state === "checking" ? (
        <p className="text-muted-foreground text-sm">
          {t("checking", "Looking for the Matrix server…")}
        </p>
      ) : (
        <>
          {!hs ? (
            <p className="text-muted-foreground text-sm">
              {t("nohomeserver", "No server is set: the client uses its own.")}
            </p>
          ) : null}
          <iframe
            title="Matrix"
            src={m.frame}
            // a page a setting names: it runs its scripts, forms and popups on its own origin, but
            // never navigates the workbench (no allow-top-navigation)
            sandbox={FRAME_SANDBOX}
            className="min-h-0 w-full flex-1 bg-background"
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
