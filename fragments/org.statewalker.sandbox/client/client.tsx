// The sandbox fragment's client half (statewalker/statewalker-root#848, S1 and S2): the grant
// panel, which shows the grant ("none" for each empty part) and the commands a sandbox may be
// offered, unchecked until granted; and the script panel, which holds the sandbox: an iframe on a
// random origin with a CellB runtime of its own (frame.ts, runtime.ts) and its broker in this page
// (broker.ts), whose token the page narrows to the grant and narrows again on every change.

import type { ClientContext, ClientRenderer } from "@statewalker/core.kernel/client";
import { runOn, useModel } from "@statewalker/core.workbench.view-shadcn";
import { Badge, Button, Checkbox, Input, Label, Textarea } from "@statewalker/ui.view.shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState } from "react";
import { ID, type OfferedCommand, SANDBOX_VIEW, ShowSandbox } from "../src/api.js";
import { EMPTY_GRANT, type SandboxGrant as Grant } from "../src/grant.js";
import { createSandboxBroker, type SandboxBroker } from "./broker.js";
import { openSandboxFrame, type SandboxFrame } from "./frame.js";
import { sandboxOrigin } from "./origin.js";

/** What the page gave this client half when it started (its `narrow` above all). */
let page: ClientContext | undefined;

/** The runtime page of a sandbox: the fragment's asset beside this module in the build. */
const framePath = () => new URL(`./${ID}/assets/frame.html`, import.meta.url).pathname;

const EXAMPLE = `export default {
  async fetch(request, env) {
    const notes = await env.BROKER.call("org.statewalker.notes/list", {});
    return Response.json({ notes });
  },
};
`;

type Model = { grant?: Grant; revision?: number; offered?: OfferedCommand[] };

const words = (value: string) => value.split(/[\s,]+/).filter(Boolean);

/** The grant, and the form that changes it (the view's `grant` action). */
export function SandboxGrant({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Model;
  const grant = model.grant ?? EMPTY_GRANT;
  const offered = model.offered ?? [];
  const [folder, setFolder] = useState(grant.folder ?? "");
  const [commands, setCommands] = useState<string[]>([...grant.commands]);
  const [network, setNetwork] = useState(grant.network.join(" "));
  // another connection's change (or this one's, echoed): the form starts from it again
  useEffect(() => {
    setFolder(grant.folder ?? "");
    setCommands([...grant.commands]);
    setNetwork(grant.network.join(" "));
  }, [model.revision]);
  const toggle = (id: string, on: boolean) =>
    setCommands((now) => (on ? [...new Set([...now, id])] : now.filter((c) => c !== id)));
  const apply = () =>
    runOn(client, surfaceId, "grant", {
      folder: folder.trim(),
      commands,
      network: words(network),
    });
  const none = (list: readonly string[]) => (list.length ? list.join(", ") : "none");
  return (
    <section className="flex flex-col gap-3 rounded-md border p-3" aria-label="Grant">
      <h5 className="font-medium text-sm">Grant</h5>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Folder</dt>
        <dd data-testid="grant-folder">{grant.folder ?? "none"}</dd>
        <dt className="text-muted-foreground">Commands</dt>
        <dd data-testid="grant-commands">{none(grant.commands)}</dd>
        <dt className="text-muted-foreground">Network</dt>
        <dd data-testid="grant-network">{none(grant.network)}</dd>
      </dl>
      <div className="flex flex-col gap-1">
        <Label htmlFor="sandbox-folder">Folder (a resource URI, the sandbox's /)</Label>
        <Input
          id="sandbox-folder"
          placeholder="resource://notes/demo"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
        />
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm">Commands</legend>
        {offered.length ? null : (
          <p className="text-muted-foreground text-sm">No command is offered to sandboxes</p>
        )}
        {offered.map((c) => (
          <div key={c.id} className="flex items-center gap-2">
            <Checkbox
              id={`sandbox-command-${c.id}`}
              data-command={c.id}
              checked={commands.includes(c.id)}
              onCheckedChange={(on) => toggle(c.id, on === true)}
            />
            <Label htmlFor={`sandbox-command-${c.id}`} className="font-normal">
              {c.title} <span className="text-muted-foreground">({c.id})</span>
            </Label>
          </div>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1">
        <Label htmlFor="sandbox-network">Network (origins, space-separated)</Label>
        <Input
          id="sandbox-network"
          placeholder="https://api.example.org"
          value={network}
          onChange={(e) => setNetwork(e.target.value)}
        />
      </div>
      <Button size="sm" className="self-start" onClick={apply}>
        Apply
      </Button>
    </section>
  );
}

/** The sandbox: its origin, a script, and the sandbox's answer. */
export function SandboxScript({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Model;
  const container = useRef<HTMLDivElement>(null);
  const sandbox = useRef<{ broker: SandboxBroker; frame: SandboxFrame } | undefined>(undefined);
  const [origin, setOrigin] = useState("");
  const [failure, setFailure] = useState("");
  const [code, setCode] = useState(EXAMPLE);
  const [answer, setAnswer] = useState("");
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const narrow = page?.narrow;
    if (!container.current) return;
    if (!narrow) {
      setFailure("This page cannot narrow its token: no sandbox opens.");
      return;
    }
    let opened: { broker: SandboxBroker; frame: SandboxFrame };
    try {
      const template =
        document.querySelector<HTMLMetaElement>('meta[name="sandbox-origin"]')?.content ||
        undefined;
      const location = sandboxOrigin(new URL(window.location.href), template);
      const broker = createSandboxBroker({ id: location.id, narrow });
      const frame = openSandboxFrame({
        origin: location.origin,
        broker,
        container: container.current,
        path: framePath(),
      });
      opened = { broker, frame };
    } catch (error) {
      setFailure((error as Error).message);
      return;
    }
    sandbox.current = opened;
    setOrigin(opened.frame.origin);
    // for the console and the browser checks: never reachable from the sandbox (another origin)
    Object.assign(window, { statewalkerSandbox: opened });
    return () => {
      opened.frame.close();
      sandbox.current = undefined;
    };
  }, []);
  // the grant in force follows the runtime's: a new token on every change
  useEffect(() => {
    const opened = sandbox.current;
    if (!opened || !model.grant) return;
    opened.broker.setGrant(model.grant).catch((error) => setFailure((error as Error).message));
  }, [model.revision, origin]);
  const run = async () => {
    const opened = sandbox.current;
    if (!opened) return;
    setRunning(true);
    try {
      setAnswer(JSON.stringify(await opened.frame.run(code), null, 2));
    } catch (error) {
      const e = error as { code?: string; message?: string };
      setAnswer(JSON.stringify({ error: { code: e.code, message: e.message } }, null, 2));
    } finally {
      setRunning(false);
    }
  };
  return (
    <section className="flex flex-col gap-3 rounded-md border p-3" aria-label="Script">
      <div className="flex items-center gap-2">
        <h5 className="font-medium text-sm">Script</h5>
        {origin ? (
          <Badge variant="secondary" data-testid="sandbox-origin">
            {origin}
          </Badge>
        ) : null}
      </div>
      {failure ? <p className="text-destructive text-sm">{failure}</p> : null}
      <Textarea
        aria-label="Script"
        className="min-h-40 font-mono text-xs"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <Button size="sm" className="self-start" disabled={!origin || running} onClick={run}>
        Run
      </Button>
      <pre data-testid="sandbox-answer" className="overflow-auto rounded-md bg-muted p-2 text-xs">
        {answer}
      </pre>
      <div ref={container} className="hidden" />
    </section>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("SandboxGrant", SandboxGrant);
  renderer.component?.("SandboxScript", SandboxScript);
  renderer.surface?.({
    match: SANDBOX_VIEW,
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Sandbox"),
    icon: "app-window",
    zone: "main",
  });
}

/** Keeps what the page gives (its `narrow`), and opens the sandbox view. */
export async function start(context: ClientContext): Promise<void> {
  page = context;
  await context.run(ShowSandbox.id, {});
}
