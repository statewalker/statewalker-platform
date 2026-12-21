// Composition (the Why page): the template application running in this tab, and two fragments the
// reader can add to it or take out while it runs. The lists below come from the app runtime itself:
// the fragments it runs, the commands it answers, the views its fragments open.
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { type CompositionState, OPTIONAL, startComposition } from "./composition-model.ts";
import { mount, registryFor, Surface, viewClient } from "./surfaces.tsx";

export async function composition(): Promise<HTMLElement> {
  const app = await startComposition();
  const registry = registryFor(app.host, app.runtime);
  const client = await viewClient(app.host, app.runtime, "composition");
  const first = await app.state();

  function Demo() {
    const [state, setState] = useState<CompositionState>(first);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const toggle = async (id: string) => {
      setBusy(true);
      setError("");
      try {
        setState(await (state.installed.includes(id) ? app.remove(id) : app.install(id)));
      } catch (e) {
        setError(String((e as Error).message ?? e));
      } finally {
        setBusy(false);
      }
    };
    const bySource = new Map<string, string[]>();
    for (const c of state.commands)
      bySource.set(c.source, [...(bySource.get(c.source) ?? []), c.id]);
    return (
      <div className="grid gap-4" data-ready="">
        <div className="flex flex-wrap items-center gap-2">
          {OPTIONAL.map((o) => {
            const on = state.installed.includes(o.id);
            return (
              <Button
                key={o.id}
                variant={on ? "outline" : "default"}
                disabled={busy}
                data-toggle={o.id}
                onClick={() => toggle(o.id)}
              >
                {on ? `Remove ${o.title}` : `Add ${o.title}`}
              </Button>
            );
          })}
          <span className="text-sm text-muted-foreground">
            {OPTIONAL.map((o) => `${o.title}: ${o.what}`).join(" · ")}
          </span>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Card>
          <CardHeader>
            <CardTitle>What the runtime runs</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {state.installed.map((id) => (
              <div key={id} className="flex flex-wrap items-baseline gap-1" data-fragment={id}>
                <code className="font-medium">{id}</code>
                {(bySource.get(id) ?? []).map((c) => (
                  <Badge key={c} variant="secondary" data-command={c}>
                    {c.slice(id.length + 1)}
                  </Badge>
                ))}
              </div>
            ))}
          </CardContent>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2">
          {state.views.map((v) => (
            <Card key={v.surfaceId} data-view={v.fragment}>
              <CardContent className="pt-6">
                <Surface client={client} surfaceId={v.surfaceId} registry={registry} />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }
  return mount("composition", <Demo />);
}
