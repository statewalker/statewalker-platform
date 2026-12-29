// The previewer's client half (statewalker/statewalker-root#859): the preview view's panel, one
// component of webrun-views-react's tree drawn with the shadcn kit (@statewalker/core.ui.view-shadcn)
// around a frame of the preview's session origin. The origin is PeerShare's session shell
// (`@statewalker/fragment.peershare/session`): the page frames its relay and answers every
// request of it here, reading the project's output folder through the content route as this
// page's member (`client/serve.ts`). The frame reloads when the view's `version` moves on (a
// build wrote the output).

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Icon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
} from "@statewalker/core.ui.view-shadcn";
import {
  APP_SERVICE_KEY,
  openSession,
  type Session,
  sessionOrigins,
  sessionTemplate,
} from "@statewalker/fragment.peershare/session";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState } from "react";
import { PREVIEW_PANEL, PREVIEW_VIEW_PREFIX } from "../src/api.js";
import { serveOutput } from "./serve.js";

interface Model {
  labels?: Record<string, string>;
  project?: string;
  name?: string;
  projects?: { uri: string; name: string }[];
  output?: string;
  built?: boolean;
  session?: string;
  /** The change stream's batch that last wrote the output: the frame reloads. */
  version?: number;
  /** The change stream's batch that last changed which projects there are: the list is read again. */
  stale?: number;
  /** The project the member works in, which the view follows. */
  current?: string;
  /** The project it stays on instead. */
  pinned?: string;
  error?: string;
}

/** The page's context (its content route, as its member), once the page shows its runtime. */
let page: ClientContext | undefined;

/** How a session is opened: PeerShare's shell on the page's session origins; a test sets its
 * own. Undefined: the page's host serves none. */
export type Opener = (name: string, handler: (r: Request) => Promise<Response>) => Promise<Session>;
let opener: Opener | undefined | null = null;

function defaultOpener(): Opener | undefined {
  const origins = sessionOrigins(new URL(location.href), sessionTemplate());
  if (!origins) return undefined;
  return (name, handler) =>
    openSession({
      name,
      origin: origins,
      services: [{ key: APP_SERVICE_KEY, path: "/", handler }],
    });
}

export function setOpener(o: Opener | undefined): void {
  opener = o;
}

/** One session per preview view, while the page lives; its handler reads the view's output now. */
const sessions = new Map<
  string,
  { name: string; session: Promise<Session>; output: { at: string } }
>();

function sessionOf(view: string, name: string, output: string, open: Opener) {
  let s = sessions.get(view);
  if (s && s.name !== name) {
    void s.session.then((x) => x.close()).catch(() => {});
    s = undefined;
  }
  if (!s) {
    const out = { at: output };
    const read = (uri: string) =>
      page
        ? page.content.read(uri)
        : Promise.reject(Object.assign(new Error("no page"), { status: 404 }));
    const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
    s = { name, output: out, session: open(name, (r) => serveOutput(read, out.at, r, isolated)) };
    sessions.set(view, s);
  }
  s.output.at = output;
  return s.session;
}

export function PreviewPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t = (key: string, english: string) => l[key] ?? english;
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  const [url, setUrl] = useState<string>();
  const [failure, setFailure] = useState("");
  const [reloads, setReloads] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!m.session || !m.output) return;
    if (opener === null) opener = defaultOpener();
    if (!opener) {
      setFailure("nosessions");
      return;
    }
    let live = true;
    sessionOf(surfaceId, m.session, m.output, opener)
      .then((s) => {
        if (!live) return;
        setUrl(s.url("/"));
        setFailure("");
      })
      .catch((e) => live && setFailure(String((e as Error)?.message ?? e)));
    return () => {
      live = false;
    };
  }, [surfaceId, m.session, m.output]);

  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "projects", {});
  }, [m.stale, client, surfaceId]);

  // told of the project worked in, or shown again with none read yet: read as this member
  const { project = "", pinned, current } = m;
  useEffect(() => {
    if (!project || (!pinned && current && current !== project))
      runOn(client, surfaceId, "follow", {});
  }, [project, pinned, current, client, surfaceId]);

  const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={m.project ?? ""} onValueChange={(project) => act("project", { project })}>
          <SelectTrigger className="w-56" aria-label={t("view.project", "Project")}>
            <SelectValue placeholder={t("view.project", "Project")} />
          </SelectTrigger>
          <SelectContent>
            {(m.projects ?? []).map((p) => (
              <SelectItem key={p.uri} value={p.uri}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {(m.projects?.length ?? 0) > 1 ? (
          <Toggle
            size="sm"
            variant="outline"
            aria-label={t("view.pin", "Stay on this project")}
            title={t("view.pin", "Stay on this project")}
            pressed={!!m.pinned}
            onPressedChange={(on) => act("pin", { on })}
          >
            <Icon name="pin" plain />
          </Toggle>
        ) : null}
        <Button size="sm" variant="outline" onClick={() => setReloads((n) => n + 1)}>
          {t("view.reload", "Reload")}
        </Button>
        <Button size="sm" onClick={() => act("build")}>
          {t("view.build", "Build")}
        </Button>
        {url ? (
          <Button size="sm" variant="ghost" asChild>
            <a href={url} target="_blank" rel="noopener" referrerPolicy="origin">
              {t("view.open", "Open in a new tab")}
            </a>
          </Button>
        ) : null}
        {isolated ? (
          <Badge variant="secondary">{t("view.isolated", "Cross-origin isolated")}</Badge>
        ) : null}
      </div>
      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      {failure ? (
        <Alert variant="destructive">
          <AlertDescription>
            {failure === "nosessions"
              ? t("view.nosessions", "No session origin here: nothing can be previewed.")
              : failure}
          </AlertDescription>
        </Alert>
      ) : null}
      {!m.projects?.length ? (
        <p className="text-muted-foreground text-sm">
          {t("view.noprojects", "No project to preview.")}
        </p>
      ) : m.built === false ? (
        <p className="text-muted-foreground text-sm">
          {t("view.nooutput", "Nothing built yet: build the project to preview it.")}
        </p>
      ) : url ? (
        <iframe
          key={`${m.version ?? 0}-${reloads}`}
          ref={frame}
          title={m.name ?? "preview"}
          src={url}
          // the frame is cross-origin isolated too where the page is (Astro's shared memory)
          allow="cross-origin-isolated"
          className="min-h-0 w-full flex-1 rounded-md border bg-background"
        />
      ) : null}
    </div>
  );
}

/** Registers the preview view's panel. Its tab (title and icon) is the view type's, sent with
 * its surface (ADR fragment-declaration-api, point 5). */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PREVIEW_PANEL, PreviewPanel);
  renderer.surface?.({ match: (id) => id.startsWith(PREVIEW_VIEW_PREFIX), embeds: true });
}

export function start(context: ClientContext): void {
  page = context;
}
