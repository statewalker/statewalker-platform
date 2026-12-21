// Commands (the Elements page): a palette of every command the running fragments contribute. Pick
// one, edit its arguments, and run it as yourself (the JSON API), or ask the agent to call it (MCP's
// tools/call, for the commands exposed to agents). The views below are the same runtime's, so what
// a command did shows there too.
import {
  Badge,
  Button,
  Card,
  CardContent,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { type PaletteEntry, startCommands } from "./commands-model.ts";
import { mount, registryFor, Surface, viewClient } from "./surfaces.tsx";

type Outcome =
  | { by: "you"; ok: boolean; shown: string }
  | { by: "agent"; ok: boolean; shown: string; request: string };

export async function commands(): Promise<HTMLElement> {
  const app = await startCommands();
  const registry = registryFor(app.host, app.runtime);
  const client = await viewClient(app.host, app.runtime, "commands");
  const views: string[] = [];
  for (const show of ["org.statewalker.tally/show", "org.statewalker.todos/show"])
    views.push(
      ((await app.run(show, {})) as { value?: { surfaceId: string } }).value?.surfaceId as string,
    );
  const groups = new Map<string, PaletteEntry[]>();
  for (const c of app.palette) groups.set(c.source, [...(groups.get(c.source) ?? []), c]);

  function Demo() {
    const [picked, setPicked] = useState<PaletteEntry>(
      app.palette.find((c) => c.id === "org.statewalker.todos/add") ??
        (app.palette[0] as PaletteEntry),
    );
    const [args, setArgs] = useState(JSON.stringify(picked.example));
    const [outcome, setOutcome] = useState<Outcome>();
    const pick = (entry: PaletteEntry) => {
      setPicked(entry);
      setArgs(JSON.stringify(entry.example));
      setOutcome(undefined);
    };
    const parsed = () => {
      try {
        return JSON.parse(args || "{}");
      } catch {
        return undefined;
      }
    };
    const runAsYou = async () => {
      const r = await app.run(picked.id, parsed() ?? {});
      setOutcome({ by: "you", ok: r.ok, shown: r.ok ? JSON.stringify(r.value, null, 2) : r.error });
    };
    const askAgent = async () => {
      const r = await app.agent(picked.id, parsed() ?? {});
      setOutcome({
        by: "agent",
        ok: r.ok,
        shown: JSON.stringify(r.response, null, 2),
        request: JSON.stringify(r.request, null, 2),
      });
    };
    return (
      <div className="grid gap-4" data-ready="">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <Command className="rounded-lg border">
            <CommandInput placeholder="Find a command…" />
            <CommandList className="max-h-72">
              <CommandEmpty>No command matches.</CommandEmpty>
              {[...groups].map(([source, entries]) => (
                <CommandGroup key={source} heading={source}>
                  {entries.map((c) => (
                    <CommandItem
                      key={c.id}
                      value={c.id}
                      onSelect={() => pick(c)}
                      data-command={c.id}
                    >
                      <span className="truncate">{c.id.slice(source.length + 1)}</span>
                      {c.tool && (
                        <Badge variant="secondary" className="ml-auto">
                          MCP
                        </Badge>
                      )}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
          <Card>
            <CardContent className="grid gap-3 pt-6">
              <code className="text-sm font-medium" data-picked={picked.id}>
                {picked.id}
              </code>
              <Textarea
                aria-label="Arguments (JSON)"
                className="font-mono text-xs"
                rows={2}
                value={args}
                onChange={(e) => setArgs(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <Button onClick={runAsYou} disabled={!parsed()}>
                  Run
                </Button>
                <Button variant="outline" onClick={askAgent} disabled={!picked.tool || !parsed()}>
                  Ask the agent
                </Button>
              </div>
              {!picked.tool && (
                <p className="text-xs text-muted-foreground">
                  This command is not exposed to agents: it is no MCP tool, so an agent cannot call
                  it.
                </p>
              )}
              {outcome && (
                <div className="grid gap-1 text-xs" data-outcome={outcome.ok ? "ok" : "refused"}>
                  {outcome.by === "agent" && (
                    <>
                      <span className="font-medium">The agent sent (MCP):</span>
                      <pre className="overflow-auto rounded-md bg-muted p-2">{outcome.request}</pre>
                    </>
                  )}
                  <span className="font-medium">
                    {outcome.by === "agent"
                      ? "The runtime answered:"
                      : outcome.ok
                        ? "It answered:"
                        : "It refused:"}
                  </span>
                  <pre className="overflow-auto rounded-md bg-muted p-2" data-answer="">
                    {outcome.shown}
                  </pre>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {views.map((surfaceId) => (
            <Card key={surfaceId} data-view={surfaceId}>
              <CardContent className="pt-6">
                <Surface client={client} surfaceId={surfaceId} registry={registry} />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }
  return mount("commands", <Demo />);
}
