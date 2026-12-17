// The FSM process fragment's client half (statewalker-root#792): the explorer's projected surfaces
// as components of webrun-views-react's tree, each drawing its view object's whole data model
// with the shadcn kit. ProcessLibrary: the processes the member may start; RunList: the runs,
// newest first, with their open requests; RunView: one run, its active states and requests,
// answered or declined, and Cancel and Terminate. Each offers only what its member may do (`can`).
// The names are the engine's own components' (`EXPLORER_COMPONENTS`), which replace these once
// the engine's renderer is on npm (#785).

import type { ClientContext, ClientRenderer } from "@statewalker/core.kernel/client";
import { runOn, useModel } from "@statewalker/core.workbench.view-shadcn";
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
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Icon,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@statewalker/ui.view.shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useId, useState } from "react";
import {
  type Can,
  DEBUGGER_PANELS,
  EXPLORER_COMPONENTS,
  type LibraryProcess,
  type OpenRequest,
  type RunInfo,
  type RunInstance,
  type RunListEntry,
  ShowProcesses,
  ShowRuns,
  TARGETS_COMPONENT,
  viewPrefixes,
} from "../src/api.js";
import * as debuggerPanels from "./debugger.js";

type Labels = Record<string, string>;
type Run = (name: string, context?: object) => void;

const runner =
  ({ client, surfaceId }: ComponentProps): Run =>
  (name, context = {}) =>
    runOn(client, surfaceId, name, context);

/** A refusal or failure the view reports (`status`). */
function Status({ status }: { status: unknown }) {
  if (!status) return null;
  return (
    <Alert variant="destructive">
      <Icon name="alert" plain />
      <AlertDescription>{String(status)}</AlertDescription>
    </Alert>
  );
}

const statusVariant = (status: string) =>
  status === "running"
    ? "default"
    : status === "completed"
      ? "secondary"
      : status === "failed" || status === "terminated"
        ? "destructive"
        : "outline";

function RunStatus({ status, testId }: { status: string; testId?: string }) {
  return (
    <Badge variant={statusVariant(status)} data-testid={testId}>
      {status}
    </Badge>
  );
}

/** The processes the member may start, each with its Start button. */
export function ProcessLibrary(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const processes = (model.processes ?? []) as LibraryProcess[];
  const run = runner(props);
  return (
    <div className="flex flex-col gap-2 p-1">
      {processes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.empty}</p>
      ) : (
        processes.map((p) => (
          <Card key={p.name} data-process={p.name} className="gap-0">
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-3">
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle className="text-sm">{p.name}</CardTitle>
                <CardDescription className="text-xs">{p.description}</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                aria-label={`${labels.start} ${p.name}`}
                onClick={() => run("choose", { process: p.name })}
              >
                <Icon name="play" plain />
                {labels.start}
              </Button>
            </CardHeader>
          </Card>
        ))
      )}
      <Status status={model.status} />
    </div>
  );
}

/** The runs the member may read, newest first: status, open requests, who started each. */
export function RunList(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const runs = (model.runs ?? []) as RunListEntry[];
  const run = runner(props);
  return (
    <div className="flex flex-col gap-2">
      {runs.length === 0 ? (
        <p className="p-2 text-sm text-muted-foreground">{labels.empty}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{labels.process}</TableHead>
              <TableHead>{labels.status}</TableHead>
              <TableHead>{labels.requests}</TableHead>
              <TableHead>{labels.owner}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((r) => (
              <TableRow key={r.run} data-run={r.run}>
                <TableCell>
                  <span className="font-medium">{r.process}</span>{" "}
                  <span className="font-mono text-xs text-muted-foreground">{r.run}</span>
                </TableCell>
                <TableCell>
                  <RunStatus status={r.status} />
                </TableCell>
                <TableCell className="whitespace-normal">
                  {r.requests.map((q) => q.message).join("; ")}
                </TableCell>
                <TableCell>{r.owner.name ?? r.owner.id}</TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${labels.open} ${r.process} ${r.run}`}
                    onClick={() => run("open", { run: r.run })}
                  >
                    <Icon name="eye" plain />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Status status={model.status} />
    </div>
  );
}

/** One open request: an approval is approved or rejected, any other kind answered with what is
 * typed; any request may be declined with a reason. */
function Request({ request, labels, run }: { request: OpenRequest; labels: Labels; run: Run }) {
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const answerId = useId();
  const reasonId = useId();
  const answer = (v: unknown) => run("answer", { key: request.key, value: v });
  return (
    <li
      data-request={request.key}
      className="flex flex-col gap-2 rounded-md border bg-card p-3 text-sm"
    >
      {request.kind === "approval" ? (
        <>
          <p>{request.message}</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => answer(true)}>
              <Icon name="check" plain />
              {labels.approve}
            </Button>
            <Button size="sm" variant="outline" onClick={() => answer(false)}>
              <Icon name="x" plain />
              {labels.reject}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Label htmlFor={answerId}>{request.message}</Label>
          <div className="flex gap-2">
            <Input id={answerId} value={value} onChange={(e) => setValue(e.target.value)} />
            <Button size="sm" onClick={() => answer(value)}>
              {labels.submit}
            </Button>
          </div>
        </>
      )}
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor={reasonId} className="text-xs text-muted-foreground">
            {labels.reason}
          </Label>
          <Input
            id={reasonId}
            className="h-8"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!reason.trim()}
          onClick={() => run("decline", { key: request.key, reason })}
        >
          {labels.decline}
        </Button>
      </div>
    </li>
  );
}

/** One run: its status, its instances' active states, its open requests, Cancel and Terminate. */
export function RunView(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const info = model.run as RunInfo | undefined;
  const instances = (model.instances ?? []) as RunInstance[];
  const requests = (model.requests ?? []) as OpenRequest[];
  const can = (model.can ?? {}) as Partial<Can>;
  const run = runner(props);
  const [confirm, setConfirm] = useState(false);
  if (!info) return null;
  const live = info.live;
  return (
    <div className="flex flex-col gap-3 p-1">
      <div className="flex items-center gap-2">
        <h4 className="font-medium">{info.process}</h4>
        <span className="font-mono text-xs text-muted-foreground">{info.run}</span>
        <RunStatus status={info.status} testId="run-status" />
      </div>
      <ul aria-label={labels.states} className="flex flex-col gap-1 text-sm">
        {instances.map((i) => (
          <li key={i.instance} data-instance={i.instance} className="font-mono text-xs">
            {i.instance}: {i.path.length ? i.path.join(" › ") : i.status}
          </li>
        ))}
      </ul>
      {live && can.answer && requests.length > 0 && (
        <section aria-label={labels.requests} className="flex flex-col gap-2">
          <h5 className="text-sm font-medium">{labels.requests}</h5>
          <ul className="flex flex-col gap-2">
            {requests.map((q) => (
              <Request key={`${q.instance}/${q.key}`} request={q} labels={labels} run={run} />
            ))}
          </ul>
        </section>
      )}
      {can.debug && (
        <Button size="sm" variant="ghost" onClick={() => run("debug")}>
          <Icon name="eye" plain />
          {labels.debug}
        </Button>
      )}
      {live && (can.cancel || can.terminate) && (
        <div className="flex gap-2">
          {can.cancel && (
            <Button size="sm" variant="outline" onClick={() => run("cancel", { run: info.run })}>
              <Icon name="circle-x" plain />
              {labels.cancel}
            </Button>
          )}
          {can.terminate && (
            <Button size="sm" variant="destructive" onClick={() => setConfirm(true)}>
              <Icon name="octagon-x" plain />
              {labels.terminate}
            </Button>
          )}
        </div>
      )}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{labels.terminate}</AlertDialogTitle>
            <AlertDialogDescription>{labels.confirm}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{labels.keep}</AlertDialogCancel>
            <AlertDialogAction onClick={() => run("terminate", { run: info.run })}>
              {labels.terminate}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Status status={model.status} />
    </div>
  );
}

const titleOf = (fallback: string) => (_id: string, model: unknown) =>
  String((model as { title?: string } | undefined)?.title ?? fallback);

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(EXPLORER_COMPONENTS.library, ProcessLibrary);
  renderer.component?.(EXPLORER_COMPONENTS.runs, RunList);
  renderer.component?.(EXPLORER_COMPONENTS.run, RunView);
  // the debugger (#786): its targets and a component per panel
  renderer.component?.(TARGETS_COMPONENT, debuggerPanels.DebugTargets);
  for (const { component } of Object.values(DEBUGGER_PANELS))
    renderer.component?.(
      component,
      (debuggerPanels as unknown as Record<string, typeof RunView>)[component] as typeof RunView,
    );
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.targets),
    title: titleOf("Debugger"),
    icon: "eye",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.debug),
    title: titleOf("Debugger"),
    icon: "eye",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.library),
    title: titleOf("Processes"),
    icon: "workflow",
    // the left column, the runs and each run beside it (not `home`: a page's home is one id, and
    // these are one per member)
    zone: "side",
    width: 300,
  });
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.runs),
    title: titleOf("Runs"),
    icon: "list",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.run),
    title: titleOf("Run"),
    icon: "workflow",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.start),
    title: titleOf("Start"),
    icon: "play",
  });
}

/** The member's Runs and Processes open once the page runs: the runs first, so the library's
 * side column opens left of them. */
export async function start(context: ClientContext): Promise<void> {
  await context.run(ShowRuns.id, {});
  await context.run(ShowProcesses.id, {});
}
