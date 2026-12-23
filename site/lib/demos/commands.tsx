// Commands (the Elements page): the commands of three running fragments. Pick one, edit its
// arguments, and run it as yourself (the JSON API) or as an agent would call it (MCP's tools/call,
// for the commands exposed to agents). The views below are the same runtime's, so what a command
// did shows there too.
import { Badge, Button, Card, CardContent, Textarea } from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { type PaletteEntry, startCommands } from "./commands-model.ts";
import { mount, registryFor, Surface, viewClient } from "./surfaces.tsx";

/** How long the demo waits for an answer, in milliseconds. */
const LIMIT = 5_000;

interface Outcome {
  ok: boolean;
  /** The outcome in one sentence. */
  line: string;
  /** What was sent, for a call over MCP. */
  request?: string;
  answer: string;
}

const pretty = (value: unknown) => JSON.stringify(value, null, 2);

/** The arguments typed, or undefined while they are not a JSON object. */
function parse(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** `call`'s outcome, or a refusal once it took longer than the limit. */
function within(call: Promise<Outcome>): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<Outcome>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, line: "No answer yet.", answer: "" }), LIMIT);
  });
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
}

export function commands(): Promise<HTMLElement> {
  return mount("commands", async () => {
    const app = await startCommands();
    const registry = registryFor(app.host, app.runtime);
    const client = await viewClient(app.host, app.runtime, "commands");
    const views: string[] = [];
    for (const show of ["org.statewalker.todos/show", "org.statewalker.tally/show"])
      views.push(
        ((await app.run(show, {})) as { value?: { surfaceId: string } }).value?.surfaceId as string,
      );
    const groups = new Map<string, PaletteEntry[]>();
    for (const c of app.palette) groups.set(c.source, [...(groups.get(c.source) ?? []), c]);

    function Demo() {
      const [picked, setPicked] = useState(app.palette[0] as PaletteEntry);
      const [text, setText] = useState(JSON.stringify(picked.example));
      const [outcome, setOutcome] = useState<Outcome>();
      const [busy, setBusy] = useState(false);
      const args = parse(text);
      const pick = (entry: PaletteEntry) => {
        setPicked(entry);
        setText(JSON.stringify(entry.example));
        setOutcome(undefined);
      };
      const call = async (send: (args: Record<string, unknown>) => Promise<Outcome>) => {
        if (busy || !args) return;
        setBusy(true);
        setOutcome(await within(send(args)));
        setBusy(false);
      };
      const runAsYou = () =>
        call(async (given) => {
          const r = await app.run(picked.id, given);
          return r.ok
            ? { ok: true, line: picked.say(r.value as never), answer: pretty(r.value) }
            : { ok: false, line: `Refused: ${r.error}`, answer: r.error };
        });
      const callAsAgent = () =>
        call(async (given) => {
          const r = await app.agent(picked.id, given);
          return {
            ok: r.ok,
            line: r.ok ? picked.say(JSON.parse(r.text)) : `Refused: ${r.text}`,
            request: pretty(r.request),
            answer: pretty(r.response),
          };
        });
      return (
        <div className="grid gap-4" data-ready="">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <div className="grid content-start gap-3 rounded-lg border p-3">
              {[...groups].map(([source, entries]) => (
                <fieldset key={source} className="grid gap-1">
                  <legend className="mb-1 px-2 text-xs text-muted-foreground">{source}</legend>
                  {entries.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={c === picked}
                      onClick={() => pick(c)}
                      data-command={c.id}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent aria-pressed:bg-accent aria-pressed:font-medium"
                    >
                      {c.title}
                      {c.tool && (
                        <Badge variant="secondary" className="ml-auto">
                          agents too
                        </Badge>
                      )}
                    </button>
                  ))}
                </fieldset>
              ))}
            </div>
            <Card>
              <CardContent className="grid gap-3 pt-6">
                <code className="text-sm font-medium" data-picked={picked.id}>
                  {picked.id}
                </code>
                <Textarea
                  aria-label="Arguments (JSON)"
                  aria-invalid={!args}
                  aria-describedby="swp-commands-hint"
                  className="font-mono text-xs"
                  rows={2}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setOutcome(undefined);
                  }}
                />
                <p id="swp-commands-hint" className="text-xs text-muted-foreground">
                  {args
                    ? "Its arguments, as JSON."
                    : `This is not a JSON object yet. Example: ${JSON.stringify(picked.example)}`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={runAsYou} disabled={!args} aria-disabled={busy}>
                    Run
                  </Button>
                  <Button
                    variant="outline"
                    onClick={callAsAgent}
                    disabled={!picked.tool || !args}
                    aria-disabled={busy}
                  >
                    Call it as an agent would (MCP)
                  </Button>
                </div>
                {!picked.tool && (
                  <p className="text-xs text-muted-foreground">
                    This command is not exposed to agents, so an agent has no tool for it.
                  </p>
                )}
                <p
                  role="status"
                  className={`min-h-5 text-sm ${outcome?.ok === false ? "text-destructive" : ""}`}
                  data-outcome={outcome && (outcome.ok ? "ok" : "refused")}
                >
                  {busy ? "Running…" : outcome?.line}
                </p>
                {outcome?.request && (
                  <details className="text-xs">
                    <summary>What was sent, over MCP</summary>
                    <pre className="mt-1 overflow-auto rounded-md bg-muted p-2">
                      {outcome.request}
                    </pre>
                  </details>
                )}
                {outcome?.answer && (
                  <details className="text-xs">
                    <summary>What the runtime answered</summary>
                    <pre className="mt-1 overflow-auto rounded-md bg-muted p-2">
                      {outcome.answer}
                    </pre>
                  </details>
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
    return <Demo />;
  });
}
