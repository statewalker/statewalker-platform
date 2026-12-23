// What the live demos share: their stylesheet, a React root inside a page, and a surface drawn by
// the platform's own renderer. A surface is a view object of the app runtime as one connection
// sees it: `ClientStub` (webrun-views) mirrors it over a connection to the runtime's view hub, and
// `ViewsSurface` (webrun-views-react) draws it with the platform page's registry of components
// (core.shell.browser's `pageRegistry`, on shadcn/ui), as the platform's page does.
import { pageRegistry } from "@statewalker/core.shell.browser";
import { Button } from "@statewalker/core.ui.view-shadcn";
import { ClientStub } from "@statewalker/webrun-views";
import { useSurfaceMirror, ViewsSurface } from "@statewalker/webrun-views-react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { START_FAILED, type TabHost } from "../tab-host.ts";

/** Loads `/demos.css` once (lib/demo-styles.ts): the utilities the renderer uses. */
function loadStyles() {
  if (document.querySelector("link[data-swp-demos]")) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/demos.css";
  link.dataset.swpDemos = "";
  document.head.append(link);
}

/** What a demo shows when it could not start: a sentence, the reason folded, another try. */
function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert">
      <p>{START_FAILED}</p>
      <details className="text-xs text-muted-foreground">
        <summary>The reason</summary>
        <code>{String((error as Error)?.message ?? error)}</code>
      </details>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

/** Starts a demo in a new element and returns the element for the cell to display. */
export async function mount(
  name: string,
  start: () => ReactNode | Promise<ReactNode>,
): Promise<HTMLElement> {
  loadStyles();
  const element = document.createElement("div");
  // not-content: Starlight's Markdown styles stay out of the demo
  element.className = "swp-demo not-content";
  element.dataset.demo = name;
  const root = createRoot(element);
  const attempt = async () => {
    try {
      root.render(await start());
    } catch (error) {
      root.render(<Failed error={error} retry={attempt} />);
    }
  };
  await attempt();
  return element;
}

/** The platform page's registry of components, its commands run in `runtime`. */
export function registryFor(host: TabHost, runtime: string) {
  const run = (command: string, args: unknown) =>
    host.api("runtime", runtime, "run", command, args);
  return pageRegistry({ run, content: async () => new Uint8Array() } as never).registry;
}

/** A new connection to `runtime`'s view hub, mirrored. */
export async function viewClient(host: TabHost, runtime: string, id: string) {
  return new ClientStub(id).connect((await host.connect(runtime)) as never);
}

/** One surface, as `client` sees it. */
export function Surface(props: {
  client: ClientStub;
  surfaceId: string;
  registry: ReturnType<typeof registryFor>;
}) {
  const mirror = useSurfaceMirror(props.client, { registry: props.registry });
  if (!mirror) return <p className="text-sm text-muted-foreground">Connecting…</p>;
  return <ViewsSurface mirror={mirror} surfaceId={props.surfaceId} />;
}
