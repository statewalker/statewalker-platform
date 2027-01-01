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
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Label,
  Section,
  SectionContent,
  SectionDescription,
  SectionHeader,
  SectionTitle,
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
  type AskedQuestion,
  type Can,
  DEBUG_COMPONENT,
  DEBUGGER_PANELS,
  type DebuggerPanel,
  DownloadFiles,
  EXPLORER_COMPONENTS,
  type LibraryProcess,
  type OpenRequest,
  REQUEST_COMPONENT,
  type RunHistory,
  type RunInfo,
  type RunInstance,
  type RunListEntry,
  TARGETS_COMPONENT,
  viewPrefixes,
  type Waiting,
} from "../src/api.js";
import { fieldLabel, peopleIn } from "../src/field-names.js";
import { ProcessDebugger } from "./debug/debugger.js";
import * as debuggerPanels from "./debugger.js";

type Labels = Record<string, string>;
/** `label` with its names filled in. */
const fill = (label: string | undefined, names: Record<string, string>) =>
  (label ?? "").replace(/\{(\w+)\}/g, (all, name) => names[name] ?? all);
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
    <div className="flex flex-col gap-3 p-1">
      {processes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.empty}</p>
      ) : (
        processes.map((p) => (
          <Section key={p.name} data-process={p.name}>
            <SectionHeader>
              <div className="flex min-w-0 flex-col gap-1">
                <SectionTitle>{p.name}</SectionTitle>
                <SectionDescription>{p.description}</SectionDescription>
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
            </SectionHeader>
          </Section>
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
  const runs = (model.runs ?? []) as (RunListEntry & { waiting?: Waiting[] })[];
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
                    {/* the others' questions: whom the run waits for, not what it asks them */}
                    {(r.waiting ?? [])
                      .filter(
                        (w) =>
                          !r.requests.some((q) => q.instance === w.instance && q.key === w.key),
                      )
                      .map((w) => (
                        <span key={`${w.instance}/${w.key}`} className="text-muted-foreground">
                          {fill(labels.waiting, { user: w.to })}
                        </span>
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
  people,
  required,
  missing,
  value,
  onChange,
}: {
  name: string;
  prop: Prop;
  /** How a field that must be filled in is named; none for another. */
  required?: string;
  /** Said under it when it was submitted empty. */
  missing?: string;
  /** The members a field for people offers. */
  people: string[];
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const id = useId();
  const own = prop.title ?? fieldLabel(name);
  const label = required ? fill(required, { name: own }) : own;
  const lacks = missing ? (
    <p id={`${id}-missing`} role="alert" className="text-destructive text-xs">
      {missing}
    </p>
  ) : null;
  const whom = people.length ? peopleIn(name) : undefined;
  if (whom) {
    const chosen = String(value ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    return (
      <fieldset className="flex flex-col gap-1">
        <legend className="text-xs">{label}</legend>
        <div className="flex flex-wrap gap-3">
          {people.map((user) => (
            <label key={user} className="flex items-center gap-1">
              <input
                type={whom === "one" ? "radio" : "checkbox"}
                name={`${id}-${name}`}
                checked={chosen.includes(user)}
                onChange={(e) =>
                  onChange(
                    whom === "one"
                      ? user
                      : people
                          .filter((p) => (p === user ? e.target.checked : chosen.includes(p)))
                          .join(", "),
                  )
                }
              />
              {user}
            </label>
          ))}
        </div>
        {lacks}
      </fieldset>
    );
  }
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
        {lacks}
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
        aria-required={!!required}
        aria-invalid={!!missing}
        aria-describedby={missing ? `${id}-missing` : undefined}
        value={value === undefined ? "" : String(value)}
        onChange={(e) =>
          onChange(
            numeric ? (e.target.value === "" ? undefined : Number(e.target.value)) : e.target.value,
          )
        }
      />
      {lacks}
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
  people,
  labels,
  run,
  staged,
}: {
  surfaceId: string;
  request: FormRequest;
  people: string[];
  labels: Labels;
  run: Run;
  staged: { name: string }[];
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
  /** It was submitted with a field empty that must not be. */
  const [tried, setTried] = useState(false);
  const isEmpty = (v: unknown) => v === undefined || (typeof v === "string" && !v.trim());
  const needed = (name: string) => !!request.schema?.required?.includes(name);
  // a box left alone says no
  const lacking = properties
    .filter(([name, { type }]) => needed(name) && type !== "boolean" && isEmpty(answers[name]))
    .map(([name]) => name);
  const unticked = Object.fromEntries(
    properties.flatMap(([name, { type }]) =>
      needed(name) && type === "boolean" ? [[name, false]] : [],
    ),
  );
  return (
    <li
      data-request={key}
      className="flex flex-col gap-2 border-t py-3 text-sm first:border-t-0 first:pt-0"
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
              people={people}
              required={needed(name) && prop.type !== "boolean" ? labels.required : undefined}
              missing={tried && lacking.includes(name) ? labels.missing : undefined}
              value={answers[name]}
              onChange={(v) => setAnswers((a) => ({ ...a, [name]: v }))}
            />
          ))}
          <Button
            size="sm"
            className="self-start"
            onClick={() => (lacking.length ? setTried(true) : answer({ ...unticked, ...answers }))}
          >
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

/** An answer's value in words. */
function inWords(value: unknown, labels: Labels): string {
  if (typeof value === "boolean") return (value ? labels.yes : labels.no) ?? String(value);
  if (Array.isArray(value)) return value.map((v) => inWords(v, labels)).join(", ");
  if (value && typeof value === "object") {
    const file = value as { name?: unknown };
    if (typeof file.name === "string") return file.name;
    return Object.entries(value)
      .map(([k, v]) => `${fieldLabel(k)}: ${inWords(v, labels)}`)
      .join(", ");
  }
  return String(value ?? "");
}

/** What was answered: a decision, an option's own words, or each field by its title. */
function answerInWords(q: AskedQuestion, labels: Labels): string {
  if (q.answer?.declined !== undefined) return `${labels.declined}: ${q.answer.declined}`;
  return Object.entries(q.answer?.value ?? {})
    .map(([name, value]) => {
      if (name === "decision")
        return (value === "approve" ? labels.approved : labels.rejected) ?? String(value);
      if (name === "choice")
        return q.options?.find((o) => o.value === value)?.label ?? String(value);
      const said = inWords(value, labels);
      return name === "answer" ? said : `${q.titles[name] ?? fieldLabel(name)}: ${said}`;
    })
    .join(", ");
}

/** A run's story: how it ended and what it gave, then each question, its answer, who gave it and
 * when, or whom it waits for. */
function History({ history, labels }: { history: RunHistory; labels: Labels }) {
  const when = (at: number | undefined) =>
    at === undefined ? "" : new Date(at).toLocaleString(document.documentElement.lang || undefined);
  const results = Object.entries(history.results ?? {}).flatMap(([name, value]) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.entries(value).map(([k, v]) => [k, v] as const)
      : [[name, value] as const],
  );
  return (
    <>
      {history.outcome && (
        <section aria-label={labels.outcome} className="flex flex-col gap-1">
          <p className="font-medium">
            {[
              history.outcome.replace(/\.$/, ""),
              history.by && fill(labels.by, { user: history.by }),
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
          {results.length > 0 && (
            <p className="text-sm">
              {results.map(([k, v]) => `${fieldLabel(k)}: ${inWords(v, labels)}`).join(" · ")}
            </p>
          )}
          <p className="text-xs text-muted-foreground">{when(history.endedAt)}</p>
        </section>
      )}
      {history.asked.length > 0 && (
        <section aria-label={labels.history} className="flex flex-col gap-1">
          <h5 className="text-sm font-medium">{labels.history}</h5>
          <ol className="flex flex-col">
            {history.asked.map((q) => (
              <li
                key={`${q.instance}/${q.key}/${q.at}`}
                className="flex flex-col border-t py-2 text-sm first:border-t-0"
              >
                <span>{q.message}</span>
                {q.answer ? (
                  <>
                    <span className="font-medium">{answerInWords(q, labels)}</span>
                    <span className="text-xs text-muted-foreground">
                      {[
                        !q.answer.by
                          ? labels.deadline
                          : q.answer.inPlaceBy
                            ? fill(labels.inPlace, { by: q.answer.inPlaceBy, user: q.answer.by })
                            : q.answer.by,
                        when(q.answer.at),
                      ].join(", ")}
                    </span>
                  </>
                ) : (
                  q.to &&
                  !history.status && (
                    <span className="text-xs text-muted-foreground">
                      {fill(labels.waiting, { user: q.to })}
                    </span>
                  )
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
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

/** One run: its status, how it ended, its instances' active states, its open requests, Cancel and Terminate. */
export function RunView(props: ComponentProps) {
  const model = useModel(props.client, props.surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const info = model.run as RunInfo | undefined;
  const instances = (model.instances ?? []) as RunInstance[];
  const requests = (model.requests ?? []) as (OpenRequest & { to?: string })[];
  const history = model.history as RunHistory | null | undefined;
  const can = (model.can ?? {}) as Partial<Can>;
  const run = runner(props);
  const [asked, setAsked] = useState<"cancel" | "terminate">();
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
              // answered in its own view, the one place for it
              <li
                key={`${q.instance}/${q.key}`}
                data-request={q.key}
                className="flex items-center justify-between gap-2 border-t py-2 text-sm first:border-t-0"
              >
                <span className="min-w-0">{q.message}</span>
                <Button
                  size="sm"
                  onClick={() => run("request", { key: q.key, instance: q.instance })}
                >
                  <Icon name="messages-square" plain />
                  {q.to && model.user && q.to !== model.user
                    ? fill(labels.instead, { user: q.to })
                    : labels.request}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {history && <History history={history} labels={labels} />}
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
            <Button size="sm" variant="outline" onClick={() => setAsked("cancel")}>
              <Icon name="circle-x" plain />
              {labels.cancel}
            </Button>
          )}
          {can.terminate && (
            <Button size="sm" variant="destructive" onClick={() => setAsked("terminate")}>
              <Icon name="octagon-x" plain />
              {labels.terminate}
            </Button>
          )}
        </div>
      )}
      <AlertDialog open={!!asked} onOpenChange={(open) => !open && setAsked(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asked && labels[asked]}</AlertDialogTitle>
            <AlertDialogDescription>
              {asked === "cancel" ? labels.confirmCancel : labels.confirm}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{labels.keep}</AlertDialogCancel>
            <AlertDialogAction onClick={() => asked && run(asked, { run: info.run })}>
              {asked && labels[asked]}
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
        <Section>
          <SectionHeader className="items-center">
            <div className="flex min-w-0 items-center gap-2">
              <SectionTitle>{info.process}</SectionTitle>
              <span className="font-mono text-xs text-muted-foreground">{info.run}</span>
              <RunStatus status={info.status} testId="request-run-status" />
            </div>
            <Button size="sm" variant="ghost" onClick={() => run("open")}>
              <Icon name="eye" plain />
              {labels.open}
            </Button>
          </SectionHeader>
          <SectionContent>
            {request && can.answer ? (
              <ul className="flex flex-col gap-2">
                <Request
                  surfaceId={props.surfaceId}
                  request={request}
                  people={(model.people ?? []) as string[]}
                  labels={labels}
                  run={run}
                  staged={staged}
                />
              </ul>
            ) : (
              <SectionDescription className="text-sm">
                {request?.message ?? labels.closed}
              </SectionDescription>
            )}
          </SectionContent>
        </Section>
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
