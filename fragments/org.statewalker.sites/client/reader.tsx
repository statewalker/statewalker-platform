// The website's frame, and its button to its own window. The address is a session origin of
// PeerShare's shell, apart from the application's: the page answers its requests (website.ts) for
// as long as the application is open.

import type { ClientContext, EditorTool } from "@statewalker/core.sdk/client";
import { runOn, useDocument, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import {
  APP_SERVICE_KEY,
  openSession,
  type Session,
  sessionOrigins,
  sessionTemplate,
} from "@statewalker/fragment.peershare/session";
import { OpenResource } from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { WebPage } from "../src/api.js";
import { pathOf, same, serveSite, type Website } from "./website.js";

/** The page's context: what it reads and runs, it does as its member. */
let page: ClientContext | undefined;
export const setPage = (context: ClientContext | undefined) => {
  page = context;
};

type Handler = (request: Request) => Promise<Response>;
export type Opener = (name: string, handler: Handler) => Promise<Session>;
const onOrigins = (): Opener | undefined => {
  const origin = sessionOrigins(new URL(location.href), sessionTemplate());
  return origin
    ? (name, handler) =>
        openSession({ name, origin, services: [{ key: APP_SERVICE_KEY, path: "/", handler }] })
    : undefined;
};
let openerOf = onOrigins;
/** A test's own sessions. */
export const setOpener = (opener: () => Opener | undefined) => {
  openerOf = opener;
};

interface Open {
  session: Promise<Session>;
  site: Website;
  /** The page read last: the frame comes back to it when it is drawn again. */
  at: string;
  /** Hears the page shown. */
  heard?(at: string): void;
}
/** One address per website, while the page lives: its own window goes on when the view closes. */
const opened = new Map<string, Open>();

function sessionOf(name: string, site: Website, open: Opener): Open {
  const known = opened.get(name);
  if (known) {
    known.site = site;
    return known;
  }
  const reach = {
    read: (uri: string) => page?.content.read(uri) ?? Promise.resolve(undefined),
    open: (uri: string) => void page?.run(OpenResource.id, { uri }).catch(() => {}),
  };
  const answer: Handler = async (request) => {
    const response = await serveSite(made.site, reach, request);
    if (response.ok && response.headers.get("content-type")?.startsWith("text/html")) {
      made.at = new URL(request.url).pathname;
      made.heard?.(made.at);
    }
    return response;
  };
  const made: Open = {
    site,
    at: "/",
    // an address is served by one page at a time: a second tab of the application takes another
    session: open(name, answer).catch(() =>
      open(`${name}-${crypto.randomUUID().slice(0, 8)}`, answer),
    ),
  };
  opened.set(name, made);
  // one that failed is tried again
  made.session.catch(() => opened.delete(name));
  return made;
}

/** The site's next step (Write, Stop, its report) as a tool. */
export const nextTools = (
  next: readonly { label: string; go: string; at: string }[] | undefined,
  run: (action: string, input: Record<string, string>) => void,
): EditorTool[] =>
  (next ?? []).map(({ label, go, at }) => ({
    id: "next",
    label,
    icon: go === "stop" ? "square" : go === "write" ? "pencil" : "file-text",
    group: "change",
    menu: "edit",
    run: () => run("go", { go, at }),
  }));

export function SiteReader({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as {
    labels?: Record<string, string>;
    name?: string;
    pages?: WebPage[];
    session?: string;
    version?: string;
    next?: { label: string; go: string; at: string }[];
  };
  const { labels = {}, name = "", pages = [], session, version = "" } = model;
  const [address, setAddress] = useState<{ url: string; version: string }>();
  const [failure, setFailure] = useState("");
  const none = !pages.length;
  /** The page in the frame, which its address tells. */
  const [shown, setShown] = useState("/");
  /** A page asked for from the Outline: another frame, for the reader may have left it since. */
  const [asked, setAsked] = useState(0);
  const link = useRef<HTMLAnchorElement>(null);
  // `version` stands for the pages and their texts
  useEffect(() => {
    if (!session || none) return;
    const open = openerOf();
    if (!open) return setFailure("reader.address");
    let live = true;
    const { lang, dir } = document.documentElement;
    const own = sessionOf(session, { name, pages, labels, lang, dir }, open);
    own.heard = (at) => live && setShown(at);
    own.session.then(
      (s) => {
        if (!live) return;
        setFailure("");
        setShown(own.at);
        setAddress({ url: s.url(own.at), version });
      },
      (e: Error) => live && setFailure(e.message),
    );
    return () => {
      live = false;
    };
  }, [session, name, version, none]);

  const window = labels["reader.window"] ?? "";
  const ready = !!address && !failure && !none;
  const next = JSON.stringify(model.next ?? []);
  const tools = useMemo<EditorTool[]>(
    () => [
      ...nextTools(JSON.parse(next), (action, input) => runOn(client, surfaceId, action, input)),
      ...(ready
        ? [
            {
              id: "window",
              label: window,
              icon: "external-link",
              group: "pages",
              menu: "view",
              run: () => link.current?.click(),
            },
          ]
        : []),
    ],
    [next, client, surfaceId, ready, window],
  );
  const listed = JSON.stringify(ready ? pages.map((p) => [pathOf(p), p.title]) : []);
  const outline = useMemo(() => {
    const entries = (JSON.parse(listed) as [string, string][]).map(([id, label]) => ({
      id,
      label,
    }));
    const active = shown === "/" ? entries[0]?.id : entries.find((e) => same(e.id, shown))?.id;
    return {
      entries,
      ...(active ? { active } : {}),
      go(id: string) {
        const own = session ? opened.get(session) : undefined;
        void own?.session.then((s) => {
          setAddress({ url: s.url(id), version });
          setAsked((n) => n + 1);
        });
      },
    };
  }, [listed, shown, session, version]);
  useDocument(surfaceId, { tools, outline });

  if (failure)
    return (
      <Alert variant="destructive">
        <AlertDescription>{labels[failure] ?? failure}</AlertDescription>
      </Alert>
    );
  if (none) return <p className="text-sm text-muted-foreground">{labels["reader.none"]}</p>;
  if (!address) return null;
  return (
    <div className="sw-fill flex flex-col gap-2">
      {/* the address answers only a page that comes from its application: it must say so */}
      <Button size="sm" variant="ghost" className="self-start" asChild>
        <a ref={link} href={address.url} target="_blank" rel="noopener" referrerPolicy="origin">
          {window}
        </a>
      </Button>
      <iframe
        key={`${address.version} ${asked}`}
        title={name}
        src={address.url}
        className="min-h-0 w-full flex-1 bg-background"
      />
    </div>
  );
}
