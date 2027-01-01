// The debugger's panels in the page (statewalker-root#786): one component per panel of the
// engine's debugger contract (`DEBUGGER_PANELS`), each drawing its view object's fields and
// `context` with the shadcn kit, and DebugTargets, the runs and definitions to debug. Each panel is
// a region named as the engine's debugger names it ("Run control", "Held events", …); its actions
// are the contract's. A finished run is read-only: Run control's live acts, the breakpoints and the
// held events' Force are disabled.

import { runOn, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Icon,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Toolbar,
  ToolbarButton,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemContent,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type ReactNode, useId, useRef, useState } from "react";

// biome-ignore lint/suspicious/noExplicitAny: the panels' models are the engine's JSON
type Json = any;
type Act = (name: string, input?: object) => void;

const actOn =
  ({ client, surfaceId }: ComponentProps): Act =>
  (name, input = {}) =>
    runOn(client, surfaceId, name, input);

/** A panel: a region named as the debugger names it, its problem below. */
function Panel({ name, model, children }: { name: string; model: Json; children: ReactNode }) {
  const problem = model.status || model.context?.problem;
  return (
    <section aria-label={name} className="flex flex-col gap-2 p-2 text-sm">
      {children}
      {problem ? (
        <Alert variant="destructive">
          <Icon name="alert" plain />
          <AlertDescription>{String(problem)}</AlertDescription>
        </Alert>
      ) : null}
    </section>
  );
}

/** Where the debugger stands, as the engine's debugger says it. */
export function stateOf(model: Json): string {
  const c = model.context ?? {};
  if (c.mode === "definition") return "no run yet";
  if (!c.live) return c.cursor ? `finished: read-only, at ${c.cursor}` : "finished: read-only";
  if (c.cursor) return "live, behind the live edge";
  const control = model.control;
  if (control?.stopped?.reason === "breakpoint") return "live, stopped: breakpoint";
  return control?.status === "paused" ? "live, paused" : "live";
}

const pathOf = (i: Json) => (i?.path ?? []).join(" / ");

/** What is asked before a run ends. */
const ENDS = {
  cancel: {
    label: "Cancel",
    title: "Cancel the run?",
    message: "It is asked to stop, and does not go on from there.",
    yes: "Cancel Run",
  },
  terminate: {
    label: "Terminate",
    title: "Terminate the run?",
    message: "It ends at once, wherever it is.",
    yes: "Terminate Run",
  },
};

/** Run control: Continue, Pause, the steps, Back, Restart from here, Cancel, Terminate (both ask
 * first); Start (paused or not) for a definition; in the kit's Toolbar (one tab stop, the arrow keys). */
export function RunToolbar(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const c = model.context ?? {};
  const definition = c.mode === "definition";
  const live = Boolean(c.live);
  const [asked, setAsked] = useState<keyof typeof ENDS>();
  const button = (label: string, name: string, input: object = {}, enabled = true) => (
    <ToolbarButton
      key={label}
      size="sm"
      variant="outline"
      disabled={!enabled}
      onClick={() => act(name, input)}
    >
      {label}
    </ToolbarButton>
  );
  return (
    <Panel name="Run control" model={model}>
      <div className="flex items-center gap-2">
        <span className="font-medium">{c.process}</span>
        {c.run ? <Badge variant="outline">{c.run}</Badge> : null}
        <span data-testid="debugger-state" className="text-muted-foreground">
          {stateOf(model)}
        </span>
      </div>
      <Toolbar aria-label="Run control" className="gap-1">
        {definition ? (
          <>
            {button("Start", "start")}
            {button("Start paused", "start", { paused: true })}
          </>
        ) : (
          <>
            {button("Continue", "continue")}
            {button("Pause", "pause", {}, live && !c.cursor)}
            {button("Step into", "step", { kind: "into" })}
            {button("Step over", "step", { kind: "over" })}
            {button("Step out", "step", { kind: "out" })}
            {button("Back", "back")}
            {button("Restart from here", "restart")}
            {(["cancel", "terminate"] as const).map((end) => (
              <ToolbarButton
                key={end}
                size="sm"
                variant="outline"
                disabled={!live}
                onClick={() => setAsked(end)}
              >
                {ENDS[end].label}
              </ToolbarButton>
            ))}
          </>
        )}
      </Toolbar>
      <AlertDialog open={!!asked} onOpenChange={(open) => !open && setAsked(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asked && ENDS[asked].title}</AlertDialogTitle>
            <AlertDialogDescription>{asked && ENDS[asked].message}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => asked && act(asked)}>
              {asked && ENDS[asked].yes}
            </AlertDialogAction>
            <AlertDialogCancel>Keep Running</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}

/** The run's visits over time, a track per instance (the session's window); with more tracks than
 * it shows, the children's are summed up per group ("Item ×24 in Spread"). */
export function FlameChart(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const visits = (model.timeline?.visits ?? []) as Json[];
  const groups = (model.timeline?.groups ?? []) as Json[];
  const tracks = [...new Set(visits.map((v: Json) => v.instance as string))];
  return (
    <Panel name="Timeline" model={model}>
      {tracks.length === 0 ? <p className="text-muted-foreground">No visits</p> : null}
      {tracks.map((instance) => (
        <div key={instance} data-track={instance} className="flex flex-wrap items-center gap-1">
          <span className="w-24 truncate text-muted-foreground">{instance}</span>
          {visits
            .filter((v: Json) => v.instance === instance)
            .map((v: Json) => (
              <Button
                key={`${v.state}-${v.visit}-${v.from}`}
                size="sm"
                variant="ghost"
                data-visit={v.visit}
                data-state={v.state}
                style={{ marginInlineStart: `${(v.depth ?? 0) * 4}px` }}
                onClick={() => act("pick", { instance, state: v.state })}
              >
                {v.state}
              </Button>
            ))}
        </div>
      ))}
      {groups.length ? (
        <ul aria-label="Grouped tracks" className="text-muted-foreground">
          {groups.map((g: Json) => (
            <li key={g.key} data-group={g.key}>
              {g.process} ×{g.instances} in {g.state}
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

/** The session's window of the history, each entry a step to go to. */
export function HistoryList(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const entries = (model.entries ?? []) as Json[];
  return (
    <Panel name="History" model={model}>
      <ol className="flex flex-col gap-1">
        {entries.map((e: Json) => (
          <li key={e.stamp} data-type={e.type} data-stamp={e.stamp} className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Go to step ${e.stamp}`}
              onClick={() => act("seek", { stamp: e.stamp })}
            >
              {e.type}
            </Button>
            <span className="truncate text-muted-foreground">
              {e.instance} {e.event ?? e.state ?? ""}
            </span>
          </li>
        ))}
      </ol>
      <Button size="sm" variant="outline" onClick={() => act("seek", { stamp: null })}>
        Live
      </Button>
    </Panel>
  );
}

const INSTANCE = "instance:";
const GROUP = "group:";

/** An instance of the run tree and its groups of children: each group's label ("Item ×3: 3
 * done"), expanded to its members on demand (the runtime holds which are). */
function RunNode({ node }: { node: Json }) {
  if (!node) return null;
  const groups = (node.groups ?? []) as Json[];
  return (
    <TreeItem
      value={`${INSTANCE}${node.instance}`}
      data-instance={node.instance}
      data-status={node.status}
    >
      <TreeItemContent>
        {node.process} {node.instance} <Badge variant="outline">{node.status}</Badge>
      </TreeItemContent>
      {groups.length ? (
        <TreeGroup>
          {groups.map((g: Json) => (
            <TreeItem key={g.key} value={`${GROUP}${g.key}`} data-group={g.key}>
              <TreeItemContent>{g.label}</TreeItemContent>
              <TreeGroup>
                {() =>
                  ((g.members ?? []) as Json[]).map((m: Json) => (
                    <RunNode key={m.instance} node={m} />
                  ))
                }
              </TreeGroup>
            </TreeItem>
          ))}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
}

/** The instances shown (the root, the expanded groups' members) that have groups: always open. */
function openInstances(node: Json, expanded: string[], out: string[] = []): string[] {
  if (!node || !(node.groups ?? []).length) return out;
  out.push(`${INSTANCE}${node.instance}`);
  for (const g of node.groups as Json[])
    if (expanded.includes(g.key))
      for (const m of (g.members ?? []) as Json[]) openInstances(m, expanded, out);
  return out;
}

/** The run's instances, children under their parents, large groups summed up, in the kit's Tree:
 * a click or Enter on an instance picks it; on a group (or its chevron, Right and Left) asks the
 * runtime to expand or collapse it. */
export function RunTree(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const expanded = (model.expanded ?? []) as string[];
  const ask = (group: string, open: boolean) => act(open ? "expand" : "collapse", { group });
  return (
    <Panel name="Run tree" model={model}>
      {model.tree ? (
        <Tree
          aria-label="Run tree"
          selectionMode="none"
          expanded={[
            ...openInstances(model.tree, expanded),
            ...expanded.map((g) => `${GROUP}${g}`),
          ]}
          onExpandedChange={(next) => {
            const groups = next
              .filter((v) => v.startsWith(GROUP))
              .map((v) => v.slice(GROUP.length));
            for (const g of groups) if (!expanded.includes(g)) ask(g, true);
            for (const g of expanded) if (!groups.includes(g)) ask(g, false);
          }}
          onActivate={(value) => {
            if (value.startsWith(INSTANCE)) act("pick", { instance: value.slice(INSTANCE.length) });
            else {
              const g = value.slice(GROUP.length);
              ask(g, !expanded.includes(g));
            }
          }}
        >
          <RunNode node={model.tree} />
        </Tree>
      ) : null}
    </Panel>
  );
}

/** The chart's instances: each process and the active path of its token. */
export function StateChart(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const instances = (model.instances ?? []) as Json[];
  const processes = Object.values(model.charts ?? {}) as Json[];
  return (
    <Panel name="State chart" model={model}>
      {processes.map((chart: Json) => (
        <div key={chart.key} data-process={chart.key} className="font-medium">
          {chart.key}: {(chart.states ?? []).map((s: Json) => s.key).join(", ")}
        </div>
      ))}
      <ul>
        {instances.map((i: Json) => (
          <li key={i.instance} data-instance={i.instance} data-path={pathOf(i)}>
            <Button size="sm" variant="ghost" onClick={() => act("pick", { instance: i.instance })}>
              {i.instance}: {pathOf(i)}
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The picked instance's place and variables at the cursor. */
export function DataPanel(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const instance = model.instance;
  return (
    <Panel name="Data" model={model}>
      {instance ? (
        <>
          <div data-testid="data-path">{pathOf(instance)}</div>
          <pre className="overflow-auto rounded bg-muted p-2 text-xs">
            {JSON.stringify(instance.variables ?? {}, null, 2)}
          </pre>
        </>
      ) : (
        <p className="text-muted-foreground">No instance</p>
      )}
    </Panel>
  );
}

/** A labelled text field and a button, in a form: Enter submits as the button does. After a
 * submit the field is emptied and keeps the focus, ready for the next entry (the button, disabled
 * while the field is empty, would drop it to the page: statewalker/webrun-views#25). */
function Entry({
  label,
  button,
  onSubmit,
  disabled,
}: {
  label: string;
  button: string;
  onSubmit: (value: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const empty = !value.trim();
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled || empty) return;
        onSubmit(value.trim());
        setValue("");
        input.current?.focus();
      }}
    >
      <div className="flex flex-1 flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        <Input ref={input} id={id} value={value} onChange={(e) => setValue(e.target.value)} />
      </div>
      <Button type="submit" size="sm" disabled={disabled || empty}>
        {button}
      </Button>
    </form>
  );
}

/** The session's watches, each evaluated over the instances in focus. */
export function WatchesPanel(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const watches = (model.watches ?? []) as Json[];
  const expressions = watches.map((w: Json) => w.expression);
  return (
    <Panel name="Watches" model={model}>
      <Entry
        label="Expression"
        button="Add"
        onSubmit={(e) => act("set", { watches: [...expressions, e] })}
      />
      <ul>
        {watches.map((w: Json) => (
          <li key={w.expression}>
            <code>{w.expression}</code>:{" "}
            {(w.values ?? [])
              .map((v: Json) =>
                v.error ? `${v.instance}: ${v.error}` : `${v.instance}: ${JSON.stringify(v.value)}`,
              )
              .join(", ")}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The live run's breakpoints: a kind and a target (a state or an event). */
export function BreakpointsPanel(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const live = Boolean(model.context?.live);
  const breakpoints = (model.breakpoints ?? []) as Json[];
  const kindId = useId();
  const [kind, setKind] = useState("state");
  const kept = breakpoints.map(({ kind, state, event, instance }: Json) => ({
    kind,
    ...(state ? { state } : {}),
    ...(event ? { event } : {}),
    ...(instance ? { instance } : {}),
  }));
  return (
    <Panel name="Breakpoints" model={model}>
      <div className="flex flex-col gap-1">
        <Label htmlFor={kindId}>Kind</Label>
        <select
          id={kindId}
          data-slot="native-select"
          className="h-8 rounded-md border bg-background px-2"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="state">state</option>
          <option value="event">event</option>
        </select>
      </div>
      <Entry
        label="Target"
        button="Add"
        disabled={!live}
        onSubmit={(target) => act("set", { breakpoints: [...kept, { kind, [kind]: target }] })}
      />
      <ul>
        {breakpoints.map((b: Json, i: number) => (
          <li key={`${b.kind}-${b.state ?? b.event}-${i}`} className="flex items-center gap-2">
            {b.kind} {b.state ?? b.event}
            <Button
              size="sm"
              variant="ghost"
              disabled={!live}
              aria-label={`Remove ${b.kind} ${b.state ?? b.event}`}
              onClick={() => act("set", { breakpoints: kept.filter((_, j) => j !== i) })}
            >
              <Icon name="x" plain />
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** The proposals Run control holds: each released (a step), or an event forced. */
export function HeldEventsPanel(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const live = Boolean(model.context?.live);
  const held = (model.held ?? []) as Json[];
  return (
    <Panel name="Held events" model={model}>
      <ul>
        {held.map((h: Json) => (
          <li key={h.id} className="flex items-center gap-2">
            <code>{h.event}</code> <span className="text-muted-foreground">{h.instance}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={!live}
              onClick={() => act("release", { instance: h.instance })}
            >
              Release
            </Button>
          </li>
        ))}
      </ul>
      <Entry
        label="Event"
        button="Force"
        disabled={!live}
        onSubmit={(event) => act("force", { event })}
      />
    </Panel>
  );
}

/** Expressions over the run at the cursor, evaluated on each instance in focus. */
export function QueryConsole(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const results = (model.results ?? []) as Json[];
  return (
    <Panel name="Query console" model={model}>
      <Entry label="Expression" button="Run" onSubmit={(e) => act("query", { expression: e })} />
      <ul>
        {results.map((r: Json, i: number) => (
          <li key={`${r.expression}-${i}`}>
            <code>{r.expression}</code>:{" "}
            {r.error
              ? r.error
              : (r.values ?? [])
                  .map((v: Json) =>
                    v.error
                      ? `${v.instance}: ${v.error}`
                      : `${v.instance}: ${JSON.stringify(v.value)}`,
                  )
                  .join(", ")}
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" onClick={() => act("clear")}>
        Clear
      </Button>
    </Panel>
  );
}

/** The runs and definitions an owner may debug, each opening the debugger's panels. */
export function DebugTargets(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId) as Json;
  const act = actOn(props);
  const labels = (model.labels ?? {}) as Record<string, string>;
  return (
    <Panel name="Debugger" model={model}>
      <h4 className="font-medium">{labels.processes}</h4>
      <ul>
        {((model.processes ?? []) as Json[]).map((p: Json) => (
          <li key={p.name}>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`${labels.debug} ${p.name} (definition)`}
              onClick={() => act("debug", { process: p.name })}
            >
              {p.name}
            </Button>
          </li>
        ))}
      </ul>
      <h4 className="font-medium">{labels.runs}</h4>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Run</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {((model.runs ?? []) as Json[]).map((r: Json) => (
            <TableRow key={r.run} data-run={r.run}>
              <TableCell>
                {r.process} {r.run}
              </TableCell>
              <TableCell>{r.status}</TableCell>
              <TableCell>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`${labels.debug} ${r.run}`}
                  onClick={() => act("debug", { run: r.run })}
                >
                  {labels.debug}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}
