// The scripts fragment's client half (statewalker/statewalker-root#1143, point 23): the Scripts
// view's panel, flat, drawn with the shadcn kit. It draws the view's data model (the scripts of a
// project, the runs of the one chosen, a run's answer, log and error) and runs the view's actions;
// its texts are the view's `labels`. When something moved, the runtime marks the view stale and the
// panel reads it again as its member. The Data view's panel is data.tsx.

import { agentOf } from "@statewalker/core.sdk/access";
import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  cn,
  Icon,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useId } from "react";
import {
  ACCESS_PANEL,
  ACCESS_VIEW_PREFIX,
  DATA_PANEL,
  DATA_VIEW_PREFIX,
  type Deploy,
  type RunState,
  SCRIPTS_PANEL,
  SCRIPTS_VIEW_PREFIX,
  type Schedule,
  type Script,
  type ScriptRun,
  type ScriptRunDetails,
  type ScriptsHost,
  type ScriptsVersion,
} from "../src/api.js";
import { TEXTS } from "../src/texts.js";
import { AccessPanel } from "./access.js";
import { DataPanel, usePage } from "./data.js";
import { useFollowing } from "./following.js";
import { ScheduleOf } from "./schedule.js";
import { ROW, TEXT, TITLE, timeOf } from "./styles.js";

interface Model {
  labels?: Record<string, string>;
  projects?: { uri: string; name: string }[] | null;
  project?: string | null;
  /** The scripts wait for a build: "none" yet, one "running". */
  build?: string | null;
  host?: ScriptsHost | null;
  versions?: ScriptsVersion[] | null;
  deploy?: Deploy | null;
  schedules?: Schedule[] | null;
  /** The script that answers the project's requests; whether there is a preview to open it in. */
  page?: string | null;
  opens?: boolean | null;
  scripts?: Script[] | null;
  file?: string;
  runs?: ScriptRun[] | null;
  run?: ScriptRunDetails | null;
  error?: string;
  stale?: number;
  /** The project the member works in, and the one they did when this was read. */
  current?: string | null;
  seen?: string | null;
}
type Say = (key: keyof typeof TEXTS, params?: Record<string, unknown>) => string;

const ICONS: Record<RunState, [name: string, className: string]> = {
  running: ["refresh-cw", "animate-spin text-muted-foreground"],
  ok: ["check", "text-emerald-600 dark:text-emerald-500"],
  failed: ["circle-x", "text-destructive"],
  stopped: ["square", "text-muted-foreground"],
  interrupted: ["alert", "text-amber-600 dark:text-amber-500"],
  waiting: ["lock", "text-amber-600 dark:text-amber-500"],
};

function State({ state, say }: { state: RunState; say: Say }) {
  const [name, className] = ICONS[state];
  const title = say(`state.${state}`);
  return (
    <span role="img" aria-label={title} title={title} className="shrink-0">
      <Icon name={name} plain className={className} />
    </span>
  );
}

const lasted = ({ started, ended }: ScriptRun) =>
  ended === undefined
    ? ""
    : `${((ended - started) / 1000).toFixed(ended - started < 10000 ? 2 : 0)} s`;

/** An answer as it reads best: a text as it is, anything else laid out. */
function shown(answer: string): string {
  const value = JSON.parse(answer) as unknown;
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

/** A run: its error with a way to its place, its answer and its log. */
function Run({ run, project, say }: { run: ScriptRunDetails; project: string; say: Say }) {
  const { error, input, answer, log, dropped, state } = run;
  const place = error?.path;
  return (
    <>
      {error ? (
        <div className="border-b px-2 py-1 text-destructive">
          <p className={TEXT}>{error.message}</p>
          {place ? (
            <button
              type="button"
              className="cursor-pointer underline [overflow-wrap:anywhere]"
              onClick={() =>
                void openFile(`${project}/${place.split("/").map(encodeURIComponent).join("/")}`, {
                  ownTab: true,
                  ...(error.line ? { place: { startLine: error.line } } : {}),
                })
              }
            >
              {place}
              {error.line ? `:${error.line}` : ""}
            </button>
          ) : null}
        </div>
      ) : null}
      {state === "interrupted" ? (
        <p className="px-2 py-1 text-muted-foreground">{say("run.interrupted")}</p>
      ) : null}
      {state === "ok" ? (
        <>
          <h3 className={TITLE}>{say("run.answer")}</h3>
          {answer === undefined ? (
            <p className="px-2 pb-1 text-muted-foreground">{say("run.noanswer")}</p>
          ) : (
            <pre className={cn(TEXT, "max-h-64 overflow-auto px-2 pb-1")}>{shown(answer)}</pre>
          )}
        </>
      ) : null}
      {input === undefined ? null : (
        <>
          <h3 className={TITLE}>{say("script.input")}</h3>
          <pre className={cn(TEXT, "max-h-32 overflow-auto px-2 pb-1")}>{shown(input)}</pre>
        </>
      )}
      <h3 className={TITLE}>{say("run.log")}</h3>
      {log.length ? (
        <ol aria-label={say("run.log")} className="px-2 pb-1">
          {log.map(({ at, level, text }, i) => (
            <li
              key={i}
              title={timeOf(at)}
              className={cn(
                TEXT,
                level === "error" && "text-destructive",
                level === "warn" && "text-amber-600 dark:text-amber-500",
                level === "act" && "italic text-muted-foreground",
                level === "debug" && "text-muted-foreground",
              )}
            >
              {text}
            </li>
          ))}
        </ol>
      ) : (
        <p className="px-2 pb-1 text-muted-foreground">{say("run.nolog")}</p>
      )}
      {dropped ? (
        <p className="px-2 pb-1 text-muted-foreground">{say("run.dropped", { count: dropped })}</p>
      ) : null}
    </>
  );
}

/** The versions: which runs, a way to another, and whether each save is put in use. */
function Versions(props: {
  versions: ScriptsVersion[];
  deploy: Deploy;
  say: Say;
  act: (action: string, input: Record<string, unknown>) => void;
}) {
  const { versions, deploy, say, act } = props;
  const save = useId();
  return (
    <>
      <label htmlFor={save} className="flex items-center gap-2 px-2 pb-1">
        <Checkbox
          id={save}
          checked={deploy === "save"}
          onCheckedChange={(on) => act("deploy", { deploy: on === true ? "save" : "hand" })}
        />
        {say("versions.save")}
      </label>
      <ul
        aria-label={say("versions.title")}
        className="max-h-40 shrink-0 overflow-auto border-b pb-1"
      >
        {versions.map(({ id, at, commit, used }) => (
          <li key={id} className="flex h-7 items-center gap-2 px-2" title={id}>
            <span>{timeOf(at)}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
              {commit ? (
                <span title={say("versions.commit", { commit })}>{commit.slice(0, 7)}</span>
              ) : null}
            </span>
            {used ? (
              <span className="text-muted-foreground">{say("versions.used")}</span>
            ) : (
              <Button
                size="xs"
                variant="outline"
                aria-label={`${say("versions.use")}: ${timeOf(at)}`}
                onClick={() => act("use", { version: id })}
              >
                {say("versions.use")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function ScriptsPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const say: Say = (key, params = {}) =>
    (m.labels?.[key] ?? TEXTS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  const { file, run, build } = m;
  // what is not there yet, and an empty list, may come as null
  const project = m.project ?? "";
  const host = m.host ?? "on";
  const projects = m.projects ?? [];
  const scripts = m.scripts ?? [];
  const runs = m.runs ?? [];
  const versions = m.versions ?? [];
  const schedules = m.schedules ?? [];
  const deploy = m.deploy ?? "save";
  const newest = versions[0];
  const [open, setOpen] = useViewState<boolean>(surfaceId, "versions", false);
  const makes = scripts.find((s) => s.file === file)?.makes;
  const next = (of: string) => schedules.find((s) => s.file === of)?.next;
  const [inputs, setInputs] = useViewState<Record<string, string>>(surfaceId, "inputs", {});
  const key = `${project}/${file}`;
  const input = inputs[key] ?? "";
  const inputTitle = useId();
  const answers = useId();

  // something moved (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "show", {});
  }, [m.stale, client, surfaceId]);
  useFollowing(client, surfaceId, m);

  const start = (of: string) =>
    act("run", { project, file: of, input: inputs[`${project}/${of}`] ?? "" });

  return (
    <div className="flex h-full flex-col overflow-auto text-xs">
      {m.error ? (
        <Alert variant="destructive" className="rounded-none border-x-0">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      {host === "on" ? null : (
        <p role="note" className="border-b px-2 py-1.5 text-muted-foreground">
          {say(`host.${host}`)}
        </p>
      )}
      {newest && !newest.used && deploy === "hand" ? (
        <div role="status" className="flex items-center gap-2 border-b px-2 py-1.5">
          <span className="flex-1">{say("versions.newer")}</span>
          <Button size="xs" onClick={() => act("use", { version: newest.id })}>
            {say("versions.usenewest")}
          </Button>
        </div>
      ) : null}
      {projects.length > 1 ? (
        <NativeSelect
          size="sm"
          className="m-1"
          aria-label={say("view.project")}
          value={project}
          onChange={(e) => act("show", { project: e.target.value })}
        >
          {projects.map(({ uri, name }) => (
            <NativeSelectOption key={uri} value={uri}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : null}
      {project ? (
        <div className="flex flex-wrap gap-1 px-2 py-1">
          <Button size="xs" variant="outline" onClick={() => act("data")}>
            <Icon name="database" plain />
            {say("view.data")}
          </Button>
          <Button size="xs" variant="outline" onClick={() => act("access")}>
            <Icon name="lock" plain />
            {say("view.access")}
          </Button>
          {newest ? (
            <Button
              size="xs"
              variant={open ? "secondary" : "outline"}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Icon name="history" plain />
              {say("versions.title")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {newest && open ? <Versions versions={versions} deploy={deploy} say={say} act={act} /> : null}
      {scripts.length ? (
        <ul aria-label={say("view.title")}>
          {scripts.map(({ file: name, uri, last }) => (
            <li
              key={name}
              className={cn("flex items-center border-b", name === file && "bg-accent/50")}
            >
              <button
                type="button"
                className={cn(ROW, "min-w-0 flex-1")}
                aria-current={name === file}
                onClick={() => act("show", { file: name, run: "" })}
              >
                <span className="min-w-0 flex-1 truncate" title={name}>
                  {name}
                </span>
                {name === m.page ? (
                  <span className="truncate text-muted-foreground">{say("page.mark")}</span>
                ) : null}
                {next(name) ? (
                  <span className="truncate text-muted-foreground">
                    {say("schedule.next", { at: timeOf(next(name) as number) })}
                  </span>
                ) : last ? (
                  <span className="text-muted-foreground">{timeOf(last.started)}</span>
                ) : null}
                {last ? <State state={last.state} say={say} /> : null}
              </button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`${say("script.open")}: ${name}`}
                title={say("script.open")}
                onClick={() => void openFile(uri)}
              >
                <Icon name="file-pen" plain />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`${say("script.run")}: ${name}`}
                title={say("script.run")}
                disabled={host !== "on"}
                onClick={() => start(name)}
              >
                <Icon name="play" plain />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 py-1.5 text-muted-foreground">
          {say(
            !project
              ? "view.noproject"
              : build === "none"
                ? "view.unbuilt"
                : build === "running"
                  ? "view.building"
                  : "view.empty",
          )}
          {project && build === "none" ? (
            <Button
              size="xs"
              variant="outline"
              className="mt-1 flex"
              onClick={() => act("build", {})}
            >
              {say("view.build")}
            </Button>
          ) : null}
          {project ? null : (
            <Button
              size="xs"
              variant="outline"
              className="mt-1 flex"
              onClick={() => act("create", {})}
            >
              {say("view.new")}
            </Button>
          )}
        </p>
      )}
      {file ? (
        <>
          <h2 className="border-t px-2 pt-2 font-medium break-all">{file}</h2>
          <div className="flex flex-col">
            <span id={inputTitle} className={TITLE}>
              {say("script.input")}
            </span>
            <Textarea
              aria-labelledby={inputTitle}
              rows={2}
              className="mx-2 min-h-0 w-auto rounded-none font-mono text-xs"
              placeholder={say("script.input.hint")}
              value={input}
              onChange={(e) => setInputs({ ...inputs, [key]: e.target.value })}
            />
          </div>
          <div className="flex gap-1 px-2 py-1">
            <Button size="xs" disabled={host !== "on"} onClick={() => start(file)}>
              <Icon name="play" plain />
              {say("script.run")}
            </Button>
            {run?.state === "running" ? (
              <Button size="xs" variant="outline" onClick={() => act("stop", { run: run.id })}>
                <Icon name="square" plain />
                {say("run.stop")}
              </Button>
            ) : null}
          </div>
          {/* the answer and the log, in view as it runs */}
          {run ? <Run run={run} project={project} say={say} /> : null}
          <ScheduleOf
            of={key}
            surfaceId={surfaceId}
            schedule={schedules.find((s) => s.file === file)}
            runs={host === "on"}
            say={say}
            act={act}
          />
          {makes ? (
            <>
              <h3 className={TITLE}>{say("made.title")}</h3>
              <p className="px-2 pb-1">
                {say("made.file", { file: makes.path })}{" "}
                <span className="text-muted-foreground">
                  {makes.at === undefined
                    ? say("made.none")
                    : say("made.at", { at: timeOf(makes.at), bytes: makes.bytes ?? 0 })}
                </span>
              </p>
              {makes.failed ? (
                <p className="px-2 pb-1 text-destructive">{say("made.failed")}</p>
              ) : null}
            </>
          ) : (
            <>
              <h3 className={TITLE}>{say("page.title")}</h3>
              <div className="flex items-center gap-2 px-2 pb-1">
                <label htmlFor={answers} className="flex min-w-0 flex-1 items-center gap-2">
                  <Checkbox
                    id={answers}
                    checked={m.page === file}
                    onCheckedChange={(on) => act("page", { on: on === true })}
                  />
                  {say("page.answers")}
                </label>
                {m.page === file && m.opens ? (
                  <Button size="xs" variant="outline" onClick={() => act("open")}>
                    {say("page.open")}
                  </Button>
                ) : null}
              </div>
              {m.page && m.page !== file ? (
                <p className="px-2 pb-1 text-muted-foreground">
                  {say("page.other", { file: m.page })}
                </p>
              ) : null}
            </>
          )}
          <h3 className={TITLE}>{say("runs.title")}</h3>
          {runs.length ? (
            <ul aria-label={say("runs.title")} className="max-h-40 shrink-0 overflow-auto border-b">
              {runs.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className={cn(ROW, r.id === run?.id && "bg-accent/50")}
                    aria-current={r.id === run?.id}
                    onClick={() => act("show", { run: r.id })}
                  >
                    <State state={r.state} say={say} />
                    <span>{timeOf(r.started)}</span>
                    <span className="text-muted-foreground">{lasted(r)}</span>
                    <span className="ms-auto truncate text-muted-foreground">
                      {r.request ??
                        (r.scheduled
                          ? say("run.scheduled")
                          : [r.by, r.agent && agentOf(r.agent).name].filter(Boolean).join(", "))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 pb-1 text-muted-foreground">{say("runs.empty")}</p>
          )}
        </>
      ) : null}
    </div>
  );
}

export function start(context: ClientContext): void {
  usePage(context);
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SCRIPTS_PANEL, ScriptsPanel);
  renderer.component?.(DATA_PANEL, DataPanel);
  renderer.component?.(ACCESS_PANEL, AccessPanel);
  renderer.surface?.({
    match: (id) => id.startsWith(ACCESS_VIEW_PREFIX),
    title: (_id, model) =>
      String((model as { title?: string } | undefined)?.title ?? TEXTS["access.title"]),
    icon: "lock",
    zone: "aside",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(DATA_VIEW_PREFIX),
    title: (_id, model) =>
      String((model as { title?: string } | undefined)?.title ?? "Scripts' data"),
    icon: "database",
    zone: "aside",
  });
  // the tab says the view's own title, already in the interface language
  renderer.surface?.({
    match: (id) => id.startsWith(SCRIPTS_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Scripts"),
    icon: "square-terminal",
    zone: "aside",
  });
}
