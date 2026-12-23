// Views over A2UI: one view object of the app runtime, the hello fragment's Hello view, drawn by
// two UIs side by side. Each pane is a connection of its own to the runtime's view hub, as two
// tabs or two devices hold one; the object lives in the runtime, and both panes follow it.

import { Card, CardContent, CardHeader, CardTitle } from "@statewalker/core.ui.view-shadcn";
import { ShowHello } from "@statewalker/fragment.hello/api";
import { startTabHost } from "../tab-host.ts";
import { mount, registryFor, Surface, viewClient } from "./surfaces.tsx";

const RT = "alice/template";

export function twoViews(): Promise<HTMLElement> {
  return mount("views", async () => {
    const host = await startTabHost();
    await host.api("runtime", RT, "create", {
      id: RT,
      owner: "alice",
      application: "org.statewalker.app.template",
    });
    const registry = registryFor(host, RT);
    const panes = [
      { id: "a", title: "Alice's laptop", client: await viewClient(host, RT, "pane-a") },
      { id: "b", title: "Alice's phone", client: await viewClient(host, RT, "pane-b") },
    ];
    const { surfaceId } = await host.api("runtime", RT, "run", ShowHello.id, {});
    return (
      <div className="grid gap-4 sm:grid-cols-2" data-ready="">
        {panes.map((p) => (
          <Card key={p.id} data-pane={p.id} role="group" aria-labelledby={`swp-pane-${p.id}`}>
            <CardHeader>
              <CardTitle id={`swp-pane-${p.id}`}>{p.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <Surface client={p.client} surfaceId={surfaceId} registry={registry} />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  });
}
