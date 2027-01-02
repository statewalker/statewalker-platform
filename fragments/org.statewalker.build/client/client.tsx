// The build fragment's client half (statewalker/statewalker-root#859): the Problems view's
// panel, one component of webrun-views-react's tree drawn with the shadcn kit
// (@statewalker/core.ui.view-shadcn, nothing of its own). It draws the view's data model (the builds
// of the projects the member sees, where each stands, and the problems of the files they read)
// and runs the view's actions; its texts are the view's `labels`, in the interface language.
// When a build moves on, the runtime marks the view stale and the panel reads it again.

import type { FailedCommand } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, runOn, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button, Icon, Status } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect } from "react";
import {
  type BuildInfo,
  PROBLEMS_PANEL,
  PROBLEMS_VIEW_PREFIX,
  type ProjectProblem,
} from "../src/api.js";

interface Model {
  labels?: Record<string, string>;
  /** None until they are read for this member: a view opened again as the workspace was replaced
   * has its texts alone. */
  builds?: BuildInfo[];
  problems?: ProjectProblem[];
  /** The commands this member ran that failed lately. */
  failures?: FailedCommand[];
  error?: string;
  /** A build moved on (the runtime marks the view): the panel reads it again. */
  stale?: number;
  /** The application has a command that asks for help with a project. */
  fixes?: boolean;
}

const TONE = {
  idle: "idle",
  queued: "busy",
  running: "busy",
  ok: "good",
  failed: "bad",
} as const satisfies Record<BuildInfo["state"], string>;

/** "resource://w/site/src/a.ts" → "site/src/a.ts:3:7": a project's name and the place in it. */
const where = (p: ProjectProblem, builds: BuildInfo[]) => {
  const name = builds.find((b) => b.project === p.project)?.name ?? p.project;
  const at = p.line ? `:${p.line}${p.column ? `:${p.column}` : ""}` : "";
  return `${name}${p.path ? `/${p.path}` : ""}${at}`;
};

export function BuildProblems({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t = (key: string, english: string) => l[key] ?? english;
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  const builds = m.builds ?? [];
  const failures = m.failures ?? [];
  const problems = [...(m.problems ?? [])].sort(
    (a, b) => Number(a.severity !== "error") - Number(b.severity !== "error"),
  );

  // not read yet, or a build moved on (the runtime marks the view stale): read it, as this member
  const unread = !!m.labels && !m.builds;
  useEffect(() => {
    if (m.stale || unread) runOn(client, surfaceId, "refresh", {});
  }, [m.stale, unread, client, surfaceId]);

  const button = (icon: string, label: string, run: () => void) => (
    <Button size="icon-xs" variant="ghost" aria-label={label} title={label} onClick={run}>
      <Icon name={icon} plain />
    </Button>
  );
  return (
    <div className="flex h-full flex-col overflow-auto text-xs">
      {m.error ? (
        <Alert variant="destructive" className="rounded-none border-x-0">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      <ul aria-label={t("problems.title", "Problems")}>
        {failures.map((f) => (
          <li key={f.id} className="flex items-start gap-2 border-b px-2 py-1">
            <span title={t("severity.error", "Error")}>
              <Icon name="circle-x" plain className="text-destructive" />
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{f.message}</span>
              <span className="text-muted-foreground">{f.title}</span>
              <time className="ms-auto text-muted-foreground">
                {new Date(f.at).toLocaleTimeString()}
              </time>
            </span>
            {button("x", t("problems.dismiss", "Take off the list"), () =>
              act("dismiss", { id: f.id }),
            )}
          </li>
        ))}
        {problems.map((p, i) => (
          <li key={`${p.project}|${p.builder}|${p.path}|${p.line}|${i}`} className="border-b">
            <button
              type="button"
              className="flex w-full cursor-pointer items-start gap-2 px-2 py-1 text-start hover:bg-accent disabled:cursor-default"
              disabled={!p.path && !p.line}
              onClick={() =>
                void openFile(p.uri, {
                  ownTab: true,
                  ...(p.line ? { place: { startLine: p.line } } : {}),
                })
              }
            >
              <span title={t(`severity.${p.severity}`, p.severity)}>
                <Icon
                  name={p.severity === "error" ? "circle-x" : "alert"}
                  plain
                  className={
                    p.severity === "error"
                      ? "text-destructive"
                      : "text-amber-600 dark:text-amber-500"
                  }
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
                <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{p.message}</span>
                <span className="text-muted-foreground [overflow-wrap:anywhere]">
                  {where(p, builds)}
                </span>
                <span className="ms-auto text-muted-foreground">
                  {p.builder
                    ? (builds.find((b) => b.builder === p.builder)?.title ?? p.builder)
                    : t("problems.editor", "Editor")}
                </span>
              </span>
            </button>
          </li>
        ))}
        {problems.length || failures.length ? null : (
          <li className="border-b px-2 py-1.5 text-muted-foreground">
            {t("view.empty", "No problems.")}
          </li>
        )}
      </ul>
      <h3 className="px-2 pt-2 pb-1 font-medium text-muted-foreground">
        {t("builds.title", "Builds")}
      </h3>
      {builds.length ? (
        <ul aria-label={t("builds.title", "Builds")}>
          {builds.map((b) => (
            <li
              key={`${b.builder}|${b.project}`}
              className="flex flex-wrap items-center gap-x-2 px-2 py-0.5"
              title={b.output}
            >
              <span className="font-medium">{b.name}</span>
              <span className="text-muted-foreground">{b.title}</span>
              <Status tone={TONE[b.state]}>
                {t(`state.${b.state}`, b.state)}
                {b.state === "running" && b.executed ? ` (${b.executed})` : ""}
                {b.errors ? ` · ${b.errors}` : ""}
              </Status>
              {b.error ? (
                <span className="text-destructive [overflow-wrap:anywhere]">{b.error}</span>
              ) : null}
              <span className="ms-auto flex">
                {m.fixes && (b.errors || b.state === "failed")
                  ? button("bot", t("builds.fix", "Fix with the assistant"), () =>
                      act("fix", { project: b.project }),
                    )
                  : null}
                {button("hammer", t("builds.build", "Build"), () =>
                  act("build", { project: b.project, builder: b.builder }),
                )}
                {button("refresh-cw", t("builds.rebuild", "Rebuild all"), () =>
                  act("build", { project: b.project, builder: b.builder, full: true }),
                )}
                {button("trash-2", t("builds.clean", "Clean"), () =>
                  act("clean", { project: b.project, builder: b.builder }),
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 pb-2 text-muted-foreground">
          {m.builds
            ? t("view.noprojects", "No project here has a builder.")
            : t("view.looking", "Looking at the projects…")}
        </p>
      )}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PROBLEMS_PANEL, BuildProblems);
  // the tab says the view's own title, already in the interface language
  renderer.surface?.({
    match: (id) => id.startsWith(PROBLEMS_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Problems"),
    icon: "alert",
    zone: "below",
  });
}
