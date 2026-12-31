// A slot of a view (`ViewType.slots`; core.host's view-slots.ts): the views that calls opened in it,
// each drawn as in a panel of its own, in the order they came. The runtime says what is in what
// (`/surface/in` of each), so a view is never drawn inside itself.

import { Button, Icon, PageScope, SameScope } from "@statewalker/core.ui.view-shadcn";
import { DIALOGS_VIEW_PREFIX } from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import { type ComponentProps, SurfaceCtx, ViewsSurface } from "@statewalker/webrun-views-react";
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PanelId, TabId, useTabId } from "./panel.js";
import { pageSurfaces } from "./surfaces.js";
import { runOn, useModel, useT } from "./workbench.js";

const WORKBENCH = "workbench";

/** The surfaces in slot `name` of `surfaceId`, as their calls were made; in a slot for one, the
 * last. Re-renders as they come and go. */
export function useInSlot(
  { client, surfaceId }: Pick<ComponentProps, "client" | "surfaceId">,
  name: string,
): string[] {
  const subscribe = useCallback((cb: () => void) => client.onChange(cb), [client]);
  const read = () => {
    const here = client.surfaceIds().flatMap((id) => {
      const at = pageSurfaces.slot(client.model(id));
      return at?.view === surfaceId && at.slot === name
        ? [{ id, order: at.order ?? 0, one: at.one }]
        : [];
    });
    here.sort((a, b) => a.order - b.order);
    const shown = here.some(({ one }) => one) ? here.slice(-1) : here;
    return shown.map(({ id }) => id).join("\n");
  };
  return useSyncExternalStore(subscribe, read).split("\n").filter(Boolean);
}

/** What fragments show in slot `name` of `surfaceId` (`/surface/filled`), each in one of its own. */
function useFilled(
  { client, surfaceId }: Pick<ComponentProps, "client" | "surfaceId">,
  name: string,
): readonly { name: string; title: string }[] {
  const subscribe = useCallback((cb: () => void) => client.onChange(cb), [client]);
  const read = () => {
    const filled = pageSurfaces.filled(client.model(surfaceId));
    return JSON.stringify(
      filled.flatMap((f) => (f.slot === name ? [{ name: f.name, title: f.title }] : [])),
    );
  };
  const said = useSyncExternalStore(subscribe, read);
  return useMemo(() => JSON.parse(said), [said]);
}

export function Slot(p: Pick<ComponentProps, "client" | "surfaceId" | "props">) {
  const name = String(p.props.name ?? "");
  const mirror = useContext(SurfaceCtx)?.mirror;
  const tab = useTabId(p.surfaceId);
  const ids = useInSlot(p, name);
  const filled = useFilled(p, name);
  if (!mirror || !(ids.length || filled.length)) return null;
  return (
    <PageScope>
      <div className="flex w-full min-w-0 flex-col gap-4" data-view-slot={name}>
        {ids.map((id) => (
          <section key={id} className="min-w-0" data-in-slot={id}>
            {/* its outline and tools are its own, not the document's it is in */}
            <TabId.Provider value={tab}>
              <PanelId.Provider value={id}>
                <ViewsSurface mirror={mirror} surfaceId={id} />
              </PanelId.Provider>
            </TabId.Provider>
          </section>
        ))}
        {filled.map((f) => (
          <div key={f.name} className="px-4">
            <Embed {...p} name={f.name} title={f.title} />
          </div>
        ))}
      </div>
    </PageScope>
  );
}

/** Asks for what the slot's own call gives (`ViewSlot.call`), as this page's member: through their
 * own view of the workbench where they have one, which a member who only reads may use too. */
const fill = (client: ClientStub, target: { view: string; slot: string; go?: boolean }) =>
  runOn(
    client,
    client.surfaceIds().find((id) => id.startsWith(DIALOGS_VIEW_PREFIX)) ?? WORKBENCH,
    "fill",
    target,
  );

/** When an empty slot is asked for again, in ms after the time before: a text just typed comes to
 * the runtime after the page draws it, and asking twice runs nothing twice. */
const ASKED_AGAIN = [150, 300, 600, 1200, 2400, 5000];

/** How often it was asked for when what stands there instead is shown: not for a moment. */
const LATE = 3;

/** The slot `name` of `surfaceId`, whose own call runs once a reader sees it; `children` stand there
 * while nothing is shown, after a second. With a `title`, a fragment shows it there (`filling()`):
 * the title stands over it, and nothing where there is nothing to show. */
export function Embed({
  name,
  title,
  children,
  ...p
}: Pick<ComponentProps, "client" | "surfaceId"> & {
  name: string;
  title?: string;
  children?: ReactNode;
}) {
  const { client, surfaceId } = p;
  const t = useT();
  const place = useRef<HTMLDivElement>(null);
  const ids = useInSlot(p, name);
  const empty = !ids.length;
  const [late, setLate] = useState(false);
  // it says itself how it is asked for again
  const first = empty ? undefined : client.model(ids[0] as string);
  const asks = !!first?.fill;
  // nobody wrote it there: that it has nothing to show is not worth a line
  const quiet = title !== undefined && !!first?.why && !asks;
  useEffect(() => {
    const element = place.current;
    if (!empty || !element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asked = 0;
    const ask = () => {
      fill(client, { view: surfaceId, slot: name });
      setLate(asked >= LATE);
      const next = ASKED_AGAIN[asked++];
      if (next) timer = setTimeout(ask, next);
    };
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        ask();
      },
      { rootMargin: "200px" },
    );
    seen.observe(element);
    return () => {
      seen.disconnect();
      clearTimeout(timer);
    };
  }, [client, surfaceId, name, empty]);
  // what it shows was read from something that changed since: it says so (`outdated`, which moves on
  // with each change), and is asked for again
  const outdated = useSyncExternalStore(
    useCallback((cb: () => void) => client.onChange(cb), [client]),
    () => (ids[0] === undefined ? undefined : client.model(ids[0])?.outdated),
  );
  useEffect(() => {
    if (outdated) fill(client, { view: surfaceId, slot: name, go: true });
  }, [client, surfaceId, name, outdated]);
  const again = t("embed.refresh", "Refresh");
  return (
    <div
      ref={place}
      data-fragment=""
      className="group/embed relative min-h-px w-full min-w-0"
      data-embed={name}
      // who put the slot there may show something of its own instead
      data-closed={first?.why ? String(first.why) : undefined}
    >
      {title && !empty && !quiet ? (
        <h2 className="pb-1 font-medium text-muted-foreground text-xs">{title}</h2>
      ) : null}
      {empty ? (
        late && <SameScope>{children}</SameScope>
      ) : quiet ? null : (
        <Slot {...p} props={{ name }} />
      )}
      {empty || asks || quiet ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          title={again}
          aria-label={again}
          className="absolute end-0 top-0 size-6 bg-background/80 text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover/embed:opacity-100 [@media(hover:none)]:opacity-100"
          onClick={() => fill(client, { view: surfaceId, slot: name, go: true })}
        >
          <Icon name="refresh-cw" className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

/** What stands in a slot for a view not shown there: why, and Open, which shows it by itself (none
 * where that would run a call again that was only shown), or Show, which shows it here. */
export function ClosedView({ client, surfaceId }: ComponentProps) {
  const { reason, open, command, args, fill: place } = useModel(client, surfaceId);
  return (
    <p className="text-muted-foreground text-sm">
      {reason}{" "}
      {open ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() =>
            place
              ? fill(client, { view: place.in, slot: place.slot, go: true })
              : runOn(client, WORKBENCH, "run", { command, args, show: true })
          }
        >
          {open}
        </Button>
      ) : null}
    </p>
  );
}
