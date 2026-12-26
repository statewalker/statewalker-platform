// A slot of a view (`ViewType.slots`; core.host's view-slots.ts): the views that calls opened in it,
// each drawn as in a panel of its own, in the order they came. The runtime says what is in what
// (`/surface/in` of each), so a view is never drawn inside itself.

import { Button } from "@statewalker/core.ui.view-shadcn";
import { type ComponentProps, SurfaceCtx, ViewsSurface } from "@statewalker/webrun-views-react";
import { useCallback, useContext, useSyncExternalStore } from "react";
import { pageSurfaces } from "./surfaces.js";
import { runOn, useModel } from "./workbench.js";

/** The surfaces in slot `name` of `surfaceId`; re-renders as they come and go. */
function useInSlot({ client, surfaceId }: ComponentProps, name: string): string[] {
  const subscribe = useCallback((cb: () => void) => client.onChange(cb), [client]);
  return useSyncExternalStore(subscribe, () =>
    client
      .surfaceIds()
      .filter((id) => {
        const at = pageSurfaces.slot(client.model(id));
        return at?.view === surfaceId && at.slot === name;
      })
      .join("\n"),
  )
    .split("\n")
    .filter(Boolean);
}

export function Slot(p: ComponentProps) {
  const name = String(p.props.name ?? "");
  const mirror = useContext(SurfaceCtx)?.mirror;
  const ids = useInSlot(p, name);
  if (!mirror || !ids.length) return null;
  return (
    <div className="flex w-full min-w-0 flex-col gap-4" data-view-slot={name}>
      {ids.map((id) => (
        <section key={id} className="min-w-0" data-in-slot={id}>
          <ViewsSurface mirror={mirror} surfaceId={id} />
        </section>
      ))}
    </div>
  );
}

/** What stands in a slot for a view not shown there: why, and Open, which shows it by itself. */
export function ClosedView({ client, surfaceId }: ComponentProps) {
  const { reason, open, command, args } = useModel(client, surfaceId);
  return (
    <p className="text-muted-foreground text-sm">
      {reason}{" "}
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0"
        onClick={() => runOn(client, "workbench", "run", { command, args })}
      >
        {open}
      </Button>
    </p>
  );
}
