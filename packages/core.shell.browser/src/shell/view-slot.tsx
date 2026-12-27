// A slot of a view (`ViewType.slots`; core.host's view-slots.ts): the views that calls opened in it,
// each drawn as in a panel of its own, in the order they came. The runtime says what is in what
// (`/surface/in` of each), so a view is never drawn inside itself.

import { Button } from "@statewalker/core.ui.view-shadcn";
import { type ComponentProps, SurfaceCtx, ViewsSurface } from "@statewalker/webrun-views-react";
import { useCallback, useContext, useSyncExternalStore } from "react";
import { PanelId, TabId, useTabId } from "./panel.js";
import { pageSurfaces } from "./surfaces.js";
import { runOn, useModel } from "./workbench.js";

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

export function Slot(p: Pick<ComponentProps, "client" | "surfaceId" | "props">) {
  const name = String(p.props.name ?? "");
  const mirror = useContext(SurfaceCtx)?.mirror;
  const tab = useTabId(p.surfaceId);
  const ids = useInSlot(p, name);
  if (!mirror || !ids.length) return null;
  return (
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
    </div>
  );
}

/** What stands in a slot for a view not shown there: why, and Open, which shows it by itself (none
 * where that would run a call again that was only shown). */
export function ClosedView({ client, surfaceId }: ComponentProps) {
  const { reason, open, command, args } = useModel(client, surfaceId);
  return (
    <p className="text-muted-foreground text-sm">
      {reason}{" "}
      {open ? (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0"
          onClick={() => runOn(client, "workbench", "run", { command, args, show: true })}
        >
          {open}
        </Button>
      ) : null}
    </p>
  );
}
