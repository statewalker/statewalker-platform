// The FSM process fragment's client half (statewalker-root#792): the explorer's projected surfaces
// as components of webrun-views-react's tree, each drawing its view object's whole data model
// with the shadcn kit. ProcessLibrary: the processes the member may start; RunList: the runs,
// newest first, with their open requests; RunView: one run, its active states and requests,
// answered or declined, and Cancel and Terminate; RequestView: one open request as a view of its
// own (#788), answered or declined there. Each offers only what its member may do (`can`).
// The names are the engine's own components' (`EXPLORER_COMPONENTS`), which replace these once
// the engine's renderer is on npm (#785).

import type { ClientContext, ClientRenderer, SurfaceGroup } from "@statewalker/core.sdk/client";
import { runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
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
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useId, useState } from "react";
import {
  type Can,
  DEBUG_COMPONENT,
  DEBUGGER_PANELS,
  type DebuggerPanel,
  DownloadFiles,
  EXPLORER_COMPONENTS,
  type LibraryProcess,
  type OpenRequest,
  REQUEST_COMPONENT,
  type RunInfo,
  type RunInstance,
  type RunListEntry,
  TARGETS_COMPONENT,
  viewPrefixes,
} from "../src/api.js";
import { fieldLabel } from "../src/field-names.js";
import { ProcessDebugger } from "./debug/debugger.js";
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
                  <div className="flex flex-col items-start gap-1">
                    {r.requests.map((q) => (
                      <Button
                        key={`${q.instance}/${q.key}`}
                        size="sm"
                        variant="link"
                        className="h-auto whitespace-normal p-0 text-start"
                        data-request={q.key}
                        onClick={() =>
                          run("request", { run: r.run, key: q.key, instance: q.instance })
                        }
                      >
                        {q.message}
                      </Button>
                    ))}
                  </div>
                </TableCell>
                <TableCell>{r.owner.name ?? r.owner.id}</TableCell>
                <TableCell className="text-end">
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
/** What a request's form needs beside the request (server.ts `run`): its answer's schema, a
 * choice's options, a files request's limits. */
type FormRequest = OpenRequest & {
  schema?: { properties?: Record<string, Prop>; required?: string[] };
  options?: { value: string; label?: string }[];
  files?: { accept?: string[]; maxFiles?: number };
};
type Prop = { type?: string; title?: string; enum?: unknown[] };

/** A field of a questions form, by its property's type: text, number, a checkbox, or radios. */
function Field({
  name,
  prop,
  value,
  onChange,
}: {
  name: string;
  prop: Prop;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const id = useId();
  const label = prop.title ?? fieldLabel(name);
  if (prop.enum)
    return (
      <fieldset className="flex flex-col gap-1">
        <legend className="text-xs">{label}</legend>
        <div className="flex flex-wrap gap-3">
          {prop.enum.map((option) => (
            <label key={String(option)} className="flex items-center gap-1">
              <input
                type="radio"
                name={`${id}-${name}`}
                checked={value === option}
                onChange={() => onChange(option)}
              />
              {String(option)}
            </label>
          ))}
        </div>
      </fieldset>
    );
  if (prop.type === "boolean")
    return (
      <div className="flex items-center gap-2">
        <Checkbox id={id} checked={value === true} onCheckedChange={(c) => onChange(c === true)} />
        <Label htmlFor={id}>{label}</Label>
      </div>
    );
  const numeric = prop.type === "number" || prop.type === "integer";
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={numeric ? "number" : "text"}
        value={value === undefined ? "" : String(value)}
        onChange={(e) =>
          onChange(
            numeric ? (e.target.value === "" ? undefined : Number(e.target.value)) : e.target.value,
          )
        }
      />
    </div>
  );
}

/** A file read as base64, for the run view's `upload`. */
const base64Of = async (file: File) => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
};

/** One open request: an approval is approved or rejected; questions and choices fill a form
 * drawn from the answer's schema; a files request uploads its files, then submits them; any other
 * kind is answered with what is typed. Any request may be declined with a reason. */
function Request({
  surfaceId,
  request,
  labels,
  run,
  staged,
  open,
}: {
  surfaceId: string;
  request: FormRequest;
  labels: Labels;
  run: Run;
  staged: { name: string }[];
  /** Opens the request as a view of its own (on the run's view). */
  open?: () => void;
}) {
  // what is typed and not sent yet, of this request
  const typed = `request ${request.instance}/${request.key}`;
  const [value, setValue] = useViewState(surfaceId, `${typed} value`, "");
  const [answers, setAnswers] = useViewState<Record<string, unknown>>(
    surfaceId,
    `${typed} answers`,
    {},
  );
  const [reason, setReason] = useViewState(surfaceId, `${typed} reason`, "");
  const answerId = useId();
  const reasonId = useId();
  const { key, instance } = request;
  const answer = (v?: unknown) =>
    run("answer", { key, instance, ...(v === undefined ? {} : { value: v }) });
  const properties = Object.entries(request.schema?.properties ?? {});
  return (
    <li data-request={key} className="flex flex-col gap-2 rounded-md border bg-card p-3 text-sm">
      {open && (
        <Button size="sm" variant="ghost" className="self-end" onClick={open}>
          <Icon name="messages-square" plain />
          {labels.request}
        </Button>
      )}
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
      ) : request.kind === "files" ? (
        <>
          <Label htmlFor={answerId}>{request.message}</Label>
          <Input
            id={answerId}
            type="file"
            aria-label={`${labels.upload} ${request.message}`}
            accept={request.files?.accept?.join(",")}
            onChange={async (e) => {
              for (const file of [...(e.target.files ?? [])])
                run("upload", {
                  key,
                  instance,
                  name: file.name,
                  type: file.type,
                  data: await base64Of(file),
                });
              e.target.value = "";
            }}
          />
          {staged.length ? (
            <p role="status" className="text-xs text-muted-foreground">
              {staged.map((f) => f.name).join(", ")}: {labels.done}
            </p>
          ) : null}
          <Button
            size="sm"
            className="self-start"
            disabled={!staged.length}
            onClick={() => answer()}
          >
            {labels.submit}
          </Button>
        </>
      ) : properties.length ? (
        <>
          <p>{request.message}</p>
          {properties.map(([name, prop]) => (
            <Field
              key={name}
              name={name}
              prop={prop}
              value={answers[name]}
              onChange={(v) => setAnswers((a) => ({ ...a, [name]: v }))}
            />
          ))}
          <Button size="sm" className="self-start" onClick={() => answer(answers)}>
            {labels.submit}
          </Button>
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
          onClick={() => run("decline", { key, instance, reason })}
        >
          {labels.decline}
        </Button>
      </div>
    </li>
  );
}

type Shown = { instance: string; key: string; path: string; label: string };
type Preview = { instance: string; path: string; text: string | null } | null;

/** The files the run's states show (`ctx.show`), each opened in a preview: its text, read from
 * the instance's files. */
function ShownFiles({
  model,
  labels,
  run,
}: {
  model: Record<string, unknown>;
  labels: Labels;
  run: Run;
}) {
  const shown = (model.shown ?? []) as Shown[];
  const preview = model.preview as Preview;
  const [open, setOpen] = useState<string | null>(null);
  if (!shown.length) return null;
  const showing = preview && open === `${preview.instance}/${preview.path}` ? preview : null;
  return (
    <section aria-label={labels.shown} className="flex flex-col gap-1 text-sm">
      {shown.map((f) => (
        <div key={`${f.instance}/${f.key}/${f.path}`} className="flex items-center gap-2">
          <span>{f.label}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOpen(`${f.instance}/${f.path}`);
              run("read", { instance: f.instance, path: f.path });
            }}
          >
            {labels.open}
          </Button>
        </div>
      ))}
      <Dialog open={showing !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{showing?.path}</DialogTitle>
          </DialogHeader>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 text-xs">
            {showing?.text ?? ""}
          </pre>
        </DialogContent>
      </Dialog>
    </section>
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
            <span data-testid="instance-download" className="ms-2 inline-flex gap-1">
              {(["zip", "tar.gz"] as const).map((format) => (
                <Button
                  key={format}
                  size="sm"
                  variant="ghost"
                  aria-label={`${labels.download} (${format})`}
                  onClick={() =>
                    download(info.run, i.instance, format).catch((e) =>
                      console.error("download failed", e),
                    )
                  }
                >
                  <Icon name="download" plain />
                </Button>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {live && can.answer && requests.length > 0 && (
        <section aria-label={labels.requests} className="flex flex-col gap-2">
          <h5 className="text-sm font-medium">{labels.requests}</h5>
          <ul className="flex flex-col gap-2">
            {requests.map((q) => (
              <Request
                surfaceId={props.surfaceId}
                key={`${q.instance}/${q.key}`}
                request={q as FormRequest}
                labels={labels}
                run={run}
                staged={
                  ((model.uploads ?? {}) as Record<string, { name: string }[]>)[
                    `${q.instance}/${q.key}`
                  ] ?? []
                }
                open={() => run("request", { key: q.key, instance: q.instance })}
              />
            ))}
          </ul>
        </section>
      )}
      <ShownFiles model={model} labels={labels} run={run} />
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

/** One open request as a view of its own (#788): its run, its message and its form, answered or
 * declined here; once it is no longer open, a note and the way to its run. */
export function RequestView(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const info = model.run as RunInfo | null | undefined;
  const request = model.request as FormRequest | null | undefined;
  const can = (model.can ?? {}) as { answer?: boolean };
  const run = runner(props);
  const staged = request
    ? (((model.uploads ?? {}) as Record<string, { name: string }[]>)[
        `${request.instance}/${request.key}`
      ] ?? [])
    : [];
  return (
    <div className="flex flex-col gap-3 p-1">
      {info && (
        <Card className="gap-0">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 p-3">
            <div className="flex min-w-0 items-center gap-2">
              <CardTitle className="text-sm">{info.process}</CardTitle>
              <span className="font-mono text-xs text-muted-foreground">{info.run}</span>
              <RunStatus status={info.status} testId="request-run-status" />
            </div>
            <Button size="sm" variant="ghost" onClick={() => run("open")}>
              <Icon name="eye" plain />
              {labels.open}
            </Button>
          </CardHeader>
          <CardContent className="p-3 pt-0">
            {request && can.answer ? (
              <ul className="flex flex-col gap-2">
                <Request
                  surfaceId={props.surfaceId}
                  request={request}
                  labels={labels}
                  run={run}
                  staged={staged}
                />
              </ul>
            ) : (
              <CardDescription className="text-sm">
                {request?.message ?? labels.closed}
              </CardDescription>
            )}
          </CardContent>
        </Card>
      )}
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
  renderer.component?.(REQUEST_COMPONENT, RequestView);
  // a run's debugger as one view (#483), in the editors' area
  renderer.component?.(DEBUG_COMPONENT, ProcessDebugger);
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.debugger),
    title: titleOf("Debugger"),
    icon: "eye",
  });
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
  // the debugger's ten panels in four groups of the main area, not one overflowing tab strip
  // (statewalker-platform#356): the run's control beside the editors with the timeline below it,
  // the run tree and chart below the editors with the data beside them
  for (const [panel, group] of Object.entries(DEBUGGER_GROUPS))
    renderer.surface?.({
      match: (id) => id.startsWith(viewPrefixes.debug) && id.endsWith(`-${panel}`),
      title: titleOf("Debugger"),
      icon: "eye",
      group,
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
    match: (id) => id.startsWith(viewPrefixes.request),
    title: titleOf("Request"),
    icon: "messages-square",
    // the column right of the editors (#788): a request a run opens shows beside the run's view,
    // never over it
    zone: "aside",
    width: 360,
  });
  renderer.surface?.({
    match: (id) => id.startsWith(viewPrefixes.start),
    title: titleOf("Start"),
    icon: "play",
  });
}

const CONTROL: SurfaceGroup = { id: "fsm-debug-control", direction: "end" };
const TIME: SurfaceGroup = { id: "fsm-debug-time", from: CONTROL.id, direction: "below" };
const STATE: SurfaceGroup = { id: "fsm-debug-state", direction: "below" };
const DATA: SurfaceGroup = { id: "fsm-debug-data", from: STATE.id, direction: "end" };
/** Where each debugger panel opens. */
const DEBUGGER_GROUPS: Record<DebuggerPanel, SurfaceGroup> = {
  toolbar: CONTROL,
  breakpoints: CONTROL,
  held: CONTROL,
  timeline: TIME,
  history: TIME,
  console: TIME,
  tree: STATE,
  chart: STATE,
  data: DATA,
  watches: DATA,
};

/** The page's context, once the client half started: what a download runs its command through. */
let page: ClientContext | undefined;

/** Downloads an instance's files as one archive the engine makes (`download-files`): saved as a
 * file of the page. */
export async function download(run: string, instance: string, format: "zip" | "tar.gz") {
  if (!page) return;
  const saved = (await page.run(DownloadFiles.id, { run, instance, format })) as {
    name: string;
    type: string;
    data: string;
  };
  const bytes = Uint8Array.from(atob(saved.data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: saved.type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: saved.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Keeps what the page gives. Which views open is the application's layout
 * (statewalker-platform#340): the processes application opens the Runs, then the library. */
export async function start(context: ClientContext): Promise<void> {
  page = context;
}
