// Composition (the Why page): the template application running in this tab, and two fragments the
// reader can add to it or take out while it runs. The lists below come from the app runtime itself:
// the fragments it runs, the commands it answers, the views its fragments open.
import { Button, Card, CardContent } from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { type CompositionState, OPTIONAL, startComposition } from "./composition-model.ts";
import { mount, registryFor, Surface, viewClient } from "./surfaces.tsx";

export function composition(): Promise<HTMLElement> {
  return mount("composition", async () => {
    const app = await startComposition();
    const registry = registryFor(app.host, app.runtime);
    const client = await viewClient(app.host, app.runtime, "composition");
    const first = await app.state();

    function Demo() {
      const [state, setState] = useState<CompositionState>(first);
      const [busy, setBusy] = useState(false);
      const [done, setDone] = useState("");
      const [error, setError] = useState("");
      const toggle = async ({ id, title }: (typeof OPTIONAL)[number]) => {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          if (state.installed.includes(id)) {
            setState(await app.remove(id));
            setDone(`${title} removed: its commands and its view are gone, its data stays.`);
          } else {
            const next = await app.install(id);
            setState(next);
            const count = next.commands.filter((c) => c.source === id).length;
            setDone(`${title} added: ${count} commands and a view.`);
          }
        } catch (e) {
          setDone("");
          setError(String((e as Error).message ?? e));
        } finally {
          setBusy(false);
        }
      };
      return (
        <div className="grid gap-4" data-ready="">
          <div className="flex flex-wrap items-center gap-2">
            {OPTIONAL.map((o) => {
              const on = state.installed.includes(o.id);
              return (
                <Button
                  key={o.id}
                  variant={on ? "outline" : "default"}
                  aria-disabled={busy}
                  data-toggle={o.id}
                  onClick={() => toggle(o)}
                >
                  {on ? `Remove ${o.title}` : `Add ${o.title}`}
                </Button>
              );
            })}
            <span className="text-sm text-muted-foreground">
              {OPTIONAL.map((o) => `${o.title}: ${o.what}`).join(" · ")}
            </span>
          </div>
          <p role="status" className="min-h-5 text-sm">
            {busy ? "Working…" : done}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {state.views.map((v) => (
              <Card key={v.surfaceId} data-view={v.fragment}>
                <CardContent className="pt-6">
                  <Surface client={client} surfaceId={v.surfaceId} registry={registry} />
                </CardContent>
              </Card>
            ))}
          </div>
          <details className="rounded-lg border p-4 text-sm">
            <summary className="font-medium">
              What the runtime runs: {state.installed.length} fragments, {state.commands.length}{" "}
              commands
            </summary>
            <dl className="mt-3 grid gap-3">
              {state.installed.map((id) => (
                <div key={id} data-fragment={id}>
                  <dt>
                    <code className="font-medium">{id}</code>
                  </dt>
                  <dd className="text-muted-foreground">
                    {state.commands
                      .filter((c) => c.source === id)
                      .map((c, i) => (
                        <span key={c.id} data-command={c.id}>
                          {i > 0 && ", "}
                          {c.id.slice(id.length + 1)}
                        </span>
                      ))}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      );
    }
    return <Demo />;
  });
}
