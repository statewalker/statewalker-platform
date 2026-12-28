// The sandbox fragment's client half (statewalker/statewalker-root#848, S1 and S2): the grant
// panel, which shows the grant ("none" for each empty part) and the commands a sandbox may be
// offered, unchecked until granted; and the script panel, which holds the sandbox: an iframe on a
// random origin with a CellB runtime of its own (frame.ts, runtime.ts) and its broker in this page
// (broker.ts), whose token the page narrows to the grant and narrows again on every change.

import { shownPath, typedUri } from "@statewalker/core.sdk";
import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Label,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState } from "react";
import { ID, type OfferedCommand, Sandbox } from "../src/api.js";
import { EMPTY_GRANT, type SandboxGrant as Grant } from "../src/grant.js";
import { pageTemplate, sandboxOrigin } from "../src/origin.js";
import { createSandboxBroker, type SandboxBroker } from "./broker.js";
import { openSandboxFrame, type SandboxFrame } from "./frame.js";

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

/** A guide's example: what it fills in the grant form and the script, and what Run answers. */
interface Example {
  title: string;
  expect: string;
  grant: { folder?: string; commands: string[]; network: string[] };
  script: string;
}

const LIST = "org.statewalker.notes/list";
const ADD = "org.statewalker.notes/add";
const script = (body: string) =>
  `export default {\n  async fetch(request, env) {\n${body}\n  },\n};\n`;

/** The guide's examples, in the order that tells the story; `origin` is this page's. */
const examples = (origin: string): Example[] => [
  {
    title: "Nothing granted",
    expect: "Refused: the grant is empty, so even reading notes is not allowed.",
    grant: { commands: [], network: [] },
    script: EXAMPLE,
  },
  {
    title: "Read your notes",
    expect: "Allowed: your notes (add one with New Note in the status bar first).",
    grant: { commands: [LIST], network: [] },
    script: EXAMPLE,
  },
  {
    title: "Write without permission",
    expect: "Refused: only List Notes is granted, not Add Note.",
    grant: { commands: [LIST], network: [] },
    script: script(
      `    const added = await env.BROKER.call("${ADD}", { text: "from the sandbox" });\n    return Response.json({ added });`,
    ),
  },
  {
    title: "Write with permission",
    expect: "Allowed: the note is added; Read your notes shows it.",
    grant: { commands: [LIST, ADD], network: [] },
    script: script(
      `    const added = await env.BROKER.call("${ADD}", { text: "from the sandbox" });\n    return Response.json({ added });`,
    ),
  },
  {
    title: "One folder",
    expect: "hello.txt is written and read back; ../ (outside the folder) is refused.",
    grant: { folder: "resource://notes/demo", commands: [], network: [] },
    script: script(
      [
        `    await env.BROKER.writeFile("hello.txt", "written by the sandbox");`,
        `    const read = await env.BROKER.readFile("hello.txt");`,
        `    const outside = await env.BROKER.readFile("../welcome.md").catch((e) => e.message);`,
        "    return Response.json({ read, outside });",
      ].join("\n"),
    ),
  },
  {
    title: "No network",
    expect: "Refused: no origin is granted, so the request never leaves.",
    grant: { commands: [], network: [] },
    script: script(
      `    const res = await fetch("https://example.com/");\n    return Response.json({ status: res.status });`,
    ),
  },
  {
    title: "One origin",
    expect: "Allowed: this page's own origin answers; every other origin stays refused.",
    grant: { commands: [], network: [origin] },
    script: script(
      `    const res = await fetch("${origin}/");\n    return Response.json({ status: res.status });`,
    ),
  },
];

/** A picked example, to the grant form and the script of this page (they keep their own state). */
const picked = new EventTarget();
const pick = (example: Example) =>
  picked.dispatchEvent(new CustomEvent<Example>("example", { detail: example }));
/** Calls `fill` with each example picked from now on; returns the unsubscriber. */
function onPick(fill: (example: Example) => void): () => void {
  const listener = (e: Event) => fill((e as CustomEvent<Example>).detail);
  picked.addEventListener("example", listener);
  return () => picked.removeEventListener("example", listener);
}

/** The grant, and the form that changes it (the view's `grant` action). */
export function SandboxGrant({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Model;
  const grant = model.grant ?? EMPTY_GRANT;
  const offered = model.offered ?? [];
  const [folder, setFolder] = useState(shownPath(grant.folder ?? ""));
  const [commands, setCommands] = useState<string[]>([...grant.commands]);
  const [network, setNetwork] = useState(grant.network.join(" "));
  // another connection's change (or this one's, echoed): the form starts from it again
  useEffect(() => {
    setFolder(shownPath(grant.folder ?? ""));
    setCommands([...grant.commands]);
    setNetwork(grant.network.join(" "));
  }, [model.revision]);
  // an example from the guide fills the form; Apply stays the person's
  useEffect(
    () =>
      onPick(({ grant: g }) => {
        setFolder(shownPath(g.folder ?? ""));
        setCommands([...g.commands]);
        setNetwork(g.network.join(" "));
      }),
    [],
  );
  const toggle = (id: string, on: boolean) =>
    setCommands((now) => (on ? [...new Set([...now, id])] : now.filter((c) => c !== id)));
  const apply = () =>
    runOn(client, surfaceId, "grant", {
      folder: typedUri(folder),
      commands,
      network: words(network),
    });
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((v) => b.includes(v));
  const changed =
    typedUri(folder) !== (grant.folder ?? "") ||
    !same(commands, grant.commands) ||
    !same(words(network), grant.network);
  const none = (list: readonly string[]) => (list.length ? list.join(", ") : "none");
  return (
    <section className="flex flex-col gap-3 rounded-md border p-3" aria-label="Grant">
      <h5 className="font-medium text-sm">Grant</h5>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Folder</dt>
        <dd data-testid="grant-folder">{grant.folder ? shownPath(grant.folder) : "none"}</dd>
        <dt className="text-muted-foreground">Commands</dt>
        <dd data-testid="grant-commands">{none(grant.commands)}</dd>
        <dt className="text-muted-foreground">Network</dt>
        <dd data-testid="grant-network">{none(grant.network)}</dd>
      </dl>
      <div className="flex flex-col gap-1">
        <Label htmlFor="sandbox-folder">Folder (the sandbox sees only what is in it)</Label>
        <Input
          id="sandbox-folder"
          placeholder="/notes/demo"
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
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={apply}>
          Apply
        </Button>
        <p className="text-muted-foreground text-sm" role="status">
          {changed ? "Changed, not in force yet: apply it first." : ""}
        </p>
      </div>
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
  const [code, setCode] = useViewState(surfaceId, "code", EXAMPLE);
  const [answer, setAnswer] = useState("");
  const [running, setRunning] = useState(false);
  // an example from the guide replaces the script; Run stays the person's
  useEffect(() => onPick((example) => setCode(example.script)), [setCode]);
  useEffect(() => {
    const narrow = page?.narrow;
    if (!container.current) return;
    if (!narrow) {
      setFailure("This page cannot narrow its token: no sandbox opens.");
      return;
    }
    let opened: { broker: SandboxBroker; frame: SandboxFrame };
    try {
      const location = sandboxOrigin(new URL(window.location.href), pageTemplate());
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
      <pre
        data-testid="sandbox-answer"
        className="overflow-auto rounded-md bg-muted p-2 text-xs empty:hidden"
      >
        {answer}
      </pre>
      <div ref={container} className="hidden" />
    </section>
  );
}

/** What the sandbox is, how to use it, and the examples that fill the forms. */
function SandboxGuide() {
  return (
    <Card className="gap-4 py-4" aria-label="How it works">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">How it works</CardTitle>
        <CardDescription>
          The sandbox runs untrusted code (a plugin, a script an agent wrote) in an iframe on a
          random origin, with a runtime of its own. The code reaches your notes, files and the
          network only through a broker, and only what the grant allows. Everything is off by
          default.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-4 text-sm">
        <ol className="list-decimal space-y-1 ps-4">
          <li>Pick an example: it fills the grant and the script.</li>
          <li>
            <strong>Apply</strong> the grant.
          </li>
          <li>
            <strong>Run</strong> the script: its answer shows under it.
          </li>
        </ol>
        <div className="flex flex-col gap-2">
          {examples(window.location.origin).map((example, i) => (
            <Button
              key={example.title}
              variant="outline"
              className="h-auto flex-col items-start gap-0.5 whitespace-normal py-2 text-start"
              onClick={() => pick(example)}
            >
              <span className="font-medium">
                {i + 1}. {example.title}
              </span>
              <span className="font-normal text-muted-foreground text-xs">{example.expect}</span>
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** The grant and the script at the left, the guide at the right (below them when narrow). */
export function SandboxWorkspace(props: ComponentProps) {
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-3">
        <SandboxGrant {...props} />
        <SandboxScript {...props} />
      </div>
      <SandboxGuide />
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.("SandboxWorkspace", SandboxWorkspace);
  // the view's tab is its view type's (title and icon); its frame gets its ports once, so it is
  // never loaded again
  renderer.surface?.({ match: Sandbox.id, embeds: true });
}

/** Keeps what the page gives (its `narrow`). The sandbox view opens by the application's layout
 * (statewalker-platform#340). */
export async function start(context: ClientContext): Promise<void> {
  page = context;
}
