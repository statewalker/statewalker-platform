// The build fragment's client half (statewalker/statewalker-root#859): the Problems view's
// panel, one component of webrun-views-react's tree drawn with the shadcn kit
// (@statewalker/core.ui.view-shadcn, nothing of its own). It draws the view's data model (the builds
// of the projects the member sees, where each stands, and the problems of the files they read)
// and runs the view's actions; its texts are the view's `labels`, in the interface language.
// When a build moves on, the runtime marks the view stale and the panel reads it again.

import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  ScrollArea,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@statewalker/core.ui.view-shadcn";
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
  builds?: BuildInfo[];
  problems?: ProjectProblem[];
  error?: string;
  /** A build moved on (the runtime marks the view): the panel reads it again. */
  stale?: number;
}

const STATE_VARIANT: Record<
  BuildInfo["state"],
  "default" | "secondary" | "destructive" | "outline"
> = {
  idle: "outline",
  queued: "secondary",
  running: "secondary",
  ok: "default",
  failed: "destructive",
};

/** A cell that wraps, a long word (an output path) anywhere: in a narrow panel the table keeps
 * every column in view instead of cutting the last ones off (statewalker-platform#397). */
const WRAP = "whitespace-normal [overflow-wrap:anywhere]";

/** Below 36rem of its card (a quarter-width dock panel, a phone) the builds table stacks: no
 * header, each build a block of its own lines (project, builder and state; its output; its
 * actions), so no column is cut off (statewalker-platform#397). One DOM, container queries. */
const STACK = {
  table: "@max-xl:block",
  head: "@max-xl:hidden",
  body: "@max-xl:block",
  row: "@max-xl:flex @max-xl:flex-wrap @max-xl:items-center @max-xl:gap-x-3 @max-xl:gap-y-1 @max-xl:py-2",
  cell: "@max-xl:p-0",
  line: "@max-xl:basis-full",
};

/** "resource://w/site/src/a.ts" → "site/src/a.ts": a project's name and the path in it. */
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
  const problems = m.problems ?? [];

  // a build moved on (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "refresh", {});
  }, [m.stale, client, surfaceId]);

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{t("builds.title", "Builds")}</CardTitle>
          <Button variant="outline" size="sm" onClick={() => act("refresh")}>
            {t("view.refresh", "Refresh")}
          </Button>
        </CardHeader>
        <CardContent className="@container">
          {builds.length ? (
            <Table className={STACK.table}>
              <TableHeader className={STACK.head}>
                <TableRow>
                  <TableHead>{t("builds.project", "Project")}</TableHead>
                  <TableHead>{t("builds.builder", "Builder")}</TableHead>
                  <TableHead>{t("builds.state", "State")}</TableHead>
                  <TableHead>{t("builds.output", "Output")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody className={STACK.body}>
                {builds.map((b) => (
                  <TableRow key={`${b.builder}|${b.project}`} className={STACK.row}>
                    <TableCell className={cn(WRAP, STACK.cell, "@max-xl:font-medium")}>
                      {b.name}
                    </TableCell>
                    <TableCell className={cn(WRAP, STACK.cell)}>{b.title}</TableCell>
                    <TableCell className={cn("whitespace-normal", STACK.cell)}>
                      <Badge variant={STATE_VARIANT[b.state]} title={b.error}>
                        {t(`state.${b.state}`, b.state)}
                        {b.state === "running" && b.executed ? ` (${b.executed})` : ""}
                        {b.errors ? ` · ${b.errors}` : ""}
                      </Badge>
                    </TableCell>
                    <TableCell
                      className={cn(WRAP, STACK.cell, STACK.line, "text-muted-foreground text-xs")}
                    >
                      {b.output}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "flex flex-wrap gap-1 whitespace-normal",
                        STACK.cell,
                        STACK.line,
                      )}
                    >
                      <Button
                        size="sm"
                        onClick={() => act("build", { project: b.project, builder: b.builder })}
                      >
                        {t("builds.build", "Build")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          act("build", { project: b.project, builder: b.builder, full: true })
                        }
                      >
                        {t("builds.rebuild", "Rebuild all")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => act("clean", { project: b.project, builder: b.builder })}
                      >
                        {t("builds.clean", "Clean")}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t("view.noprojects", "No project here has a builder.")}
            </p>
          )}
        </CardContent>
      </Card>
      <Card className="min-h-0 flex-1">
        <CardHeader>
          <CardTitle>
            {t("problems.title", "Problems")}
            {problems.length ? ` (${problems.length})` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent className="min-h-0">
          {problems.length ? (
            <ScrollArea className="h-full">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("problems.severity", "Severity")}</TableHead>
                    <TableHead>{t("problems.message", "Message")}</TableHead>
                    <TableHead>{t("problems.file", "File")}</TableHead>
                    <TableHead>{t("problems.builder", "Found by")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {problems.map((p, i) => (
                    <TableRow key={`${p.project}|${p.builder}|${p.path}|${p.line}|${i}`}>
                      <TableCell>
                        <Badge variant={p.severity === "error" ? "destructive" : "secondary"}>
                          {t(`severity.${p.severity}`, p.severity)}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-pre-wrap font-mono text-xs [overflow-wrap:anywhere]">
                        {p.message}
                      </TableCell>
                      <TableCell className={cn(WRAP, "font-mono text-xs")}>
                        {where(p, builds)}
                      </TableCell>
                      <TableCell className={cn(WRAP, "text-muted-foreground text-xs")}>
                        {p.builder
                          ? (builds.find((b) => b.builder === p.builder)?.title ?? p.builder)
                          : t("problems.editor", "Editor")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollArea>
          ) : (
            <p className="text-muted-foreground text-sm">{t("view.empty", "No problems.")}</p>
          )}
        </CardContent>
      </Card>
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
    zone: "aside",
  });
}
