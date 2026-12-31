// The jobs fragment's client half (statewalker/statewalker-root#880): the Jobs list's and a job's
// panels, components of webrun-views-react's tree drawn with the shadcn kit
// (@statewalker/core.ui.view-shadcn, nothing of its own). They draw their view's data model (the
// member's jobs; one job's progress, log, result; a badge on a job that waits on a person's
// answer) and run the view's actions; their texts are the
// view's `labels`, in the interface language. A panel reads its view again as its member when it
// mounts (a page reloaded catches up) and whenever the runtime marks it stale (a job moved on).

import { agentOf } from "@statewalker/core.sdk/access";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { PAGE, runOn, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  cn,
  Progress,
  ScrollArea,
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
import { Fragment, useEffect } from "react";
import {
  JOB_PANEL,
  JOB_VIEW_PREFIX,
  JOBS_PANEL,
  JOBS_VIEW_PREFIX,
  type JobDetail,
  type JobInfo,
  type JobStatus,
} from "../src/api.js";

type Labels = Record<string, string>;

const VARIANT: Record<JobStatus, "default" | "secondary" | "destructive" | "outline"> = {
  queued: "outline",
  running: "secondary",
  waiting: "outline",
  complete: "default",
  errored: "destructive",
  cancelled: "outline",
};

const ENDS: readonly string[] = ["complete", "errored", "cancelled"];

/** A label, its `{name}`s filled. */
const text = (l: Labels, key: string, english: string, params: Record<string, string> = {}) =>
  (l[key] ?? english).replace(/\{(\w+)\}/g, (m, name) => params[name] ?? m);

/** Reads the view again as its member: on mount, and each time it is marked stale. */
function useFresh(client: ComponentProps["client"], surfaceId: string, stale: unknown) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stale` is the trigger
  useEffect(() => {
    runOn(client, surfaceId, "refresh", {});
  }, [stale, client, surfaceId]);
}

const percent = (p: JobInfo["progress"]) =>
  p?.total ? Math.max(0, Math.min(100, Math.round((100 * p.done) / p.total))) : undefined;

/** A job's status, and "Cancelling…" while a cancel waits for its step. */
function StatusBadge({ job, l }: { job: JobInfo; l: Labels }) {
  return (
    <Badge variant={VARIANT[job.status] ?? "outline"} title={job.error}>
      {job.cancelling
        ? text(l, "job.cancelling", "Cancelling…")
        : text(l, `status.${job.status}`, job.status)}
    </Badge>
  );
}

/** "Needs an answer" or "Needs approval" on a job that waits on a person (`waitsOn`); nothing
 * otherwise. */
function WaitsBadge({ job, l }: { job: JobInfo; l: Labels }) {
  if (!job.waitsOn) return null;
  const english = job.waitsOn === "approval" ? "Needs approval" : "Needs an answer";
  return <Badge variant="default">{text(l, `waits.${job.waitsOn}`, english)}</Badge>;
}

/** A job's progress: a bar and "done / total" (a count without a total). */
function JobProgress({ job, l }: { job: JobInfo; l: Labels }) {
  const p = job.progress;
  if (!p) return <span className="text-muted-foreground text-xs">—</span>;
  const pc = percent(p);
  return (
    <div className="flex min-w-24 items-center gap-2">
      {pc !== undefined ? (
        <Progress value={pc} aria-label={text(l, "jobs.progress", "Progress")} className="flex-1" />
      ) : null}
      <span className="text-muted-foreground text-xs tabular-nums">
        {p.total !== undefined ? `${p.done} / ${p.total}` : p.done}
      </span>
    </div>
  );
}

const when = (ms: number) =>
  new Date(ms).toLocaleString(document.documentElement.lang || undefined);

/** How long an ended job took, in its largest unit. */
function took(job: JobInfo): string | undefined {
  if (!job.ended) return undefined;
  const s = Math.max(1, Math.round((job.ended - job.created) / 1000));
  const [value, unit] = s < 60 ? [s, "second"] : s < 3600 ? [s / 60, "minute"] : [s / 3600, "hour"];
  return new Intl.NumberFormat(document.documentElement.lang || undefined, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: unit === "hour" ? 1 : 0,
  }).format(value);
}

/** The jobs of the list by day, each part under its heading: a job not ended is today's, however
 * long ago it started. */
function byDay(jobs: JobInfo[], l: Labels) {
  const today = new Date().setHours(0, 0, 0, 0);
  const isToday = (j: JobInfo) => !ENDS.includes(j.status) || j.created >= today;
  return [
    { key: "today", title: text(l, "jobs.today", "Today"), jobs: jobs.filter(isToday) },
    {
      key: "earlier",
      title: text(l, "jobs.earlier", "Earlier"),
      jobs: jobs.filter((j) => !isToday(j)),
    },
  ].filter((part) => part.jobs.length);
}

/** What is going on, in a line: the jobs in progress, and those waiting for `member`'s own answer
 * (an admin sees other members' jobs too, and those wait for them). */
function summary(jobs: JobInfo[], member: string | undefined, l: Labels): string {
  const open = jobs.filter((j) => !ENDS.includes(j.status));
  const waits = open.filter((j) => j.waitsOn && j.starter === member).length;
  const running = open.length - waits;
  const line = [
    running ? text(l, "jobs.count.running", "In progress: {count}", { count: `${running}` }) : "",
    waits ? text(l, "jobs.count.waits", "Waiting for you: {count}", { count: `${waits}` }) : "",
  ].filter(Boolean);
  return line.join(" · ") || text(l, "jobs.count.none", "Nothing in progress");
}

/** Below 36rem of its card (a narrow dock panel, a phone) the table stacks: no header, each job a
 * block of its own lines, so no column is cut off. One DOM, container queries. */
const STACK = {
  table: "@max-xl:block",
  head: "@max-xl:hidden",
  body: "@max-xl:block",
  row: "@max-xl:flex @max-xl:flex-wrap @max-xl:items-center @max-xl:gap-x-3 @max-xl:gap-y-1 @max-xl:py-2",
  cell: "@max-xl:p-0",
  line: "@max-xl:basis-full",
};
const WRAP = "whitespace-normal [overflow-wrap:anywhere]";

interface ListModel {
  labels?: Labels;
  jobs?: JobInfo[];
  /** Whose list it is. */
  member?: string;
  error?: string;
  stale?: number;
}

export function JobsList({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as ListModel;
  const l = m.labels ?? {};
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  useFresh(client, surfaceId, m.stale);
  const jobs = m.jobs ?? [];
  return (
    <div className="flex h-full flex-col gap-3">
      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      <Section className="min-h-0 flex-1">
        <SectionHeader className="items-center">
          <div>
            <SectionTitle>{text(l, "view.title", "Jobs")}</SectionTitle>
            {jobs.length ? (
              <SectionDescription>{summary(jobs, m.member, l)}</SectionDescription>
            ) : null}
          </div>
          <Button variant="outline" size="sm" onClick={() => act("refresh")}>
            {text(l, "view.refresh", "Refresh")}
          </Button>
        </SectionHeader>
        <SectionContent className="@container min-h-0 flex-1">
          {jobs.length ? (
            <ScrollArea className="h-full">
              <Table className={STACK.table}>
                <TableHeader className={STACK.head}>
                  <TableRow>
                    <TableHead>{text(l, "jobs.title", "Title")}</TableHead>
                    <TableHead>{text(l, "jobs.status", "Status")}</TableHead>
                    <TableHead>{text(l, "jobs.progress", "Progress")}</TableHead>
                    <TableHead>{text(l, "jobs.started", "Started")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody className={STACK.body}>
                  {byDay(jobs, l).map((part) => (
                    <Fragment key={part.key}>
                      <TableRow className={STACK.row}>
                        <TableHead
                          colSpan={5}
                          scope="colgroup"
                          className={cn(
                            "text-muted-foreground",
                            STACK.cell,
                            STACK.line,
                            "@max-xl:h-auto",
                          )}
                        >
                          {part.title}
                        </TableHead>
                      </TableRow>
                      {part.jobs.map((job) => (
                        <TableRow key={job.id} className={STACK.row}>
                          <TableCell className={cn(WRAP, STACK.cell, STACK.line, "font-medium")}>
                            {job.title}
                            {job.agent ? (
                              <span className="ms-2 font-normal text-muted-foreground text-xs">
                                {text(l, "jobs.agent", "by {agent}", {
                                  agent: agentOf(job.agent).name,
                                })}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell
                            className={cn("flex flex-wrap gap-1 whitespace-normal", STACK.cell)}
                          >
                            <StatusBadge job={job} l={l} />
                            <WaitsBadge job={job} l={l} />
                          </TableCell>
                          <TableCell className={cn(STACK.cell, "@max-xl:flex-1")}>
                            <JobProgress job={job} l={l} />
                          </TableCell>
                          <TableCell
                            className={cn(WRAP, STACK.cell, "text-muted-foreground text-xs")}
                          >
                            {when(job.created)}
                            {job.starter ? ` · ${job.starter}` : ""}
                            {job.ended
                              ? ` · ${text(l, "jobs.took", "took {time}", { time: took(job) ?? "" })}`
                              : ""}
                          </TableCell>
                          <TableCell
                            className={cn("flex flex-wrap gap-1 whitespace-normal", STACK.cell)}
                          >
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => act("open", { job: job.id, page: PAGE })}
                            >
                              {text(l, "jobs.open", "Open")}
                            </Button>
                            {!ENDS.includes(job.status) && !job.cancelling ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => act("cancel", { job: job.id })}
                              >
                                {text(l, "jobs.cancel", "Cancel")}
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          ) : (
            <p className="text-muted-foreground text-sm">{text(l, "view.empty", "No jobs yet.")}</p>
          )}
        </SectionContent>
      </Section>
    </div>
  );
}

interface JobModel {
  labels?: Labels;
  job?: JobDetail;
  error?: string;
  stale?: number;
}

export function JobView({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as JobModel;
  const l = m.labels ?? {};
  const act = (action: string) => runOn(client, surfaceId, action, {});
  useFresh(client, surfaceId, m.stale);
  const job = m.job;
  return (
    <div className="flex h-full flex-col gap-3">
      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      {job ? (
        <>
          <Section>
            <SectionHeader className="flex-wrap items-center">
              <SectionTitle className={WRAP}>{job.title}</SectionTitle>
              <div className="flex items-center gap-2">
                <StatusBadge job={job} l={l} />
                <WaitsBadge job={job} l={l} />
                {!ENDS.includes(job.status) && !job.cancelling ? (
                  <Button size="sm" variant="outline" onClick={() => act("cancel")}>
                    {text(l, "jobs.cancel", "Cancel")}
                  </Button>
                ) : null}
              </div>
            </SectionHeader>
            <SectionContent>
              <JobProgress job={job} l={l} />
              <p className="text-muted-foreground text-xs">
                {text(l, "jobs.starter", "Started by")} {job.starter || "—"}
                {job.agent
                  ? ` (${text(l, "jobs.agent", "by {agent}", { agent: agentOf(job.agent).name })})`
                  : ""}
                {" · "}
                {when(job.created)}
                {job.ended
                  ? ` · ${text(l, "jobs.took", "took {time}", { time: took(job) ?? "" })}`
                  : ""}
              </p>
              {job.status === "errored" && job.error ? (
                <Alert variant="destructive">
                  <AlertDescription>
                    {text(l, "job.error", "Error")}: {job.error}
                  </AlertDescription>
                </Alert>
              ) : null}
              {job.status === "complete" && job.output !== undefined ? (
                <div>
                  <p className="font-medium text-sm">{text(l, "job.result", "Result")}</p>
                  <pre className="whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-xs [overflow-wrap:anywhere]">
                    {typeof job.output === "string"
                      ? job.output
                      : JSON.stringify(job.output, null, 2)}
                  </pre>
                </div>
              ) : null}
            </SectionContent>
          </Section>
          <Section className="min-h-0 flex-1">
            <SectionHeader>
              <SectionTitle>{text(l, "job.log", "Log")}</SectionTitle>
            </SectionHeader>
            <SectionContent className="min-h-0 flex-1">
              {job.log.length ? (
                <ScrollArea className="h-full">
                  <ol className="font-mono text-xs">
                    {job.log.map((line) => (
                      <li key={line.stamp} className="flex gap-3 py-0.5">
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {new Date(line.at).toLocaleTimeString(
                            document.documentElement.lang || undefined,
                          )}
                        </span>
                        <span className={WRAP}>{line.text}</span>
                      </li>
                    ))}
                  </ol>
                </ScrollArea>
              ) : (
                <p className="text-muted-foreground text-sm">
                  {text(l, "job.nolog", "Nothing logged yet.")}
                </p>
              )}
            </SectionContent>
          </Section>
        </>
      ) : null}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(JOBS_PANEL, JobsList);
  renderer.component?.(JOB_PANEL, JobView);
  // each tab says its view's own title, already in the interface language
  renderer.surface?.({
    match: (id) => id.startsWith(JOBS_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Jobs"),
    icon: "list",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(JOB_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Job"),
    icon: "list",
  });
}
