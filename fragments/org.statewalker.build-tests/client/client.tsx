// The test runner's client half: the Tests view's panel. It draws the view's data (the projects
// with tests, and what each test file said last) and runs its actions; its texts are the view's
// `labels`. A failure opens its file at its line.

import { childUri } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, runOn, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect } from "react";
import { TESTS_PANEL, TESTS_VIEW_PREFIX, type TestResult } from "../src/api.js";
import type { TestsData } from "../src/views.js";

interface Model extends Partial<TestsData> {
  labels?: Record<string, string>;
  /** A build moved on: the panel reads the view again. */
  stale?: number;
}

const MARK = {
  pass: { name: "check", className: "text-green-600 dark:text-green-500" },
  fail: { name: "circle-x", className: "text-destructive" },
  skip: { name: "ellipsis", className: "text-muted-foreground" },
} as const;

export function TestsPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const t = (key: string, english: string) => m.labels?.[key] ?? english;
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  const projects = m.projects ?? [];

  // a build moved on (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "refresh", {});
  }, [m.stale, client, surfaceId]);

  const mark = (state: TestResult["state"]) => (
    <span title={t(`state.${state}`, state)} className="shrink-0">
      <Icon name={MARK[state].name} plain className={MARK[state].className} />
    </span>
  );
  const row = "flex w-full items-start gap-2 px-2 py-0.5 text-start";
  const link = cn(row, "cursor-pointer hover:bg-accent");
  const ms = (n: number | undefined) =>
    n === undefined ? null : <span className="ms-auto shrink-0 text-muted-foreground">{n} ms</span>;

  return (
    <div className="flex h-full flex-col overflow-auto text-xs">
      {m.error ? (
        <Alert variant="destructive" className="rounded-none border-x-0">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      {projects.map(({ project, name, state, waits }) => {
        const files = (m.files ?? []).filter((f) => f.project === project);
        const tests = files.flatMap((f) => f.tests);
        const count = (s: string) => String(tests.filter((x) => x.state === s).length);
        const running = state === "running" || state === "queued";
        return (
          <section key={project} aria-label={name}>
            <h3 className="flex items-center gap-2 px-2 py-1 font-medium">
              <span>{name}</span>
              <span className="font-normal text-muted-foreground">
                {running
                  ? t("state.running", "Running")
                  : t("view.summary", "{passed} passed, {failed} failed")
                      .replace("{passed}", count("pass"))
                      .replace("{failed}", count("fail"))}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                className="ms-auto"
                aria-label={t("tests.run", "Run all tests")}
                title={t("tests.run", "Run all tests")}
                disabled={running}
                onClick={() => act("run", { project })}
              >
                <Icon name="play" plain />
              </Button>
            </h3>
            {waits && !running && files.length ? (
              <p className="px-2 pb-1 text-muted-foreground">
                {t("view.waits", "Not run: the build failed. These are the results before it.")}
              </p>
            ) : null}
            {files.map((f) => (
              // a file that failed is open, the others a click away
              <details
                key={`${f.path}|${f.state}`}
                open={f.state === "fail" && !waits}
                className={cn(waits && "opacity-60")}
              >
                <summary className={link}>
                  {mark(f.state)}
                  <span className="[overflow-wrap:anywhere]">{f.path}</span>
                  {ms(f.ms)}
                </summary>
                <ul className="ps-4">
                  {f.tests.map((x, i) => (
                    <li key={`${x.name}|${i}`}>
                      <div className={row}>
                        {mark(x.state)}
                        <span className="[overflow-wrap:anywhere]">
                          {x.name || t("tests.whole", "The whole file")}
                        </span>
                        {ms(x.ms)}
                      </div>
                      {(x.failures ?? []).map((e, j) => (
                        <button
                          key={`${e.message}|${j}`}
                          type="button"
                          className={cn(link, "ps-8")}
                          onClick={() =>
                            void openFile(childUri(project, e.path ?? f.path), {
                              ownTab: true,
                              ...(e.line ? { place: { startLine: e.line } } : {}),
                            })
                          }
                        >
                          <span className="min-w-0 flex-1">
                            <span className="whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]">
                              {e.message}
                            </span>
                            {e.diff ? (
                              <pre className="whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
                                {e.diff}
                              </pre>
                            ) : null}
                          </span>
                          <span className="text-muted-foreground">
                            {e.path ?? f.path}
                            {e.line ? `:${e.line}` : ""}
                          </span>
                        </button>
                      ))}
                    </li>
                  ))}
                </ul>
                {f.logs.length ? (
                  <pre
                    title={t("tests.console", "Console")}
                    className="whitespace-pre-wrap px-8 py-1 text-muted-foreground [overflow-wrap:anywhere]"
                  >
                    {f.logs.join("\n")}
                  </pre>
                ) : null}
              </details>
            ))}
          </section>
        );
      })}
      {projects.length ? null : (
        <p className="px-2 py-1.5 text-muted-foreground">
          {t(
            "view.none",
            "No project here has tests. Name a file like sum.test.ts in its folder tests.",
          )}
        </p>
      )}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(TESTS_PANEL, TestsPanel);
  // the tab says the view's own title, already in the interface language
  renderer.surface?.({
    match: (id) => id.startsWith(TESTS_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Tests"),
    icon: "list-checks",
    zone: "below",
  });
}
