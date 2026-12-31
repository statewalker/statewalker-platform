// What is wrong with a project (statewalker/statewalker-root#1174), gathered from those who know:
// the builds, the tests, the page. What could not be asked is said, so that an agent never takes
// silence for success.

import { type Ctx, childUri, type ProjectData } from "@statewalker/core.sdk";
import { Build, BuildStatus, ListProblems } from "@statewalker/fragment.build/api";
import { ListTests } from "@statewalker/fragment.build-tests/api";
import { type PageReport, ReadPage } from "@statewalker/fragment.preview/api";
import { type CheckResult, type Found, MAX_LISTED, MAX_SHOWN } from "./api.js";

const reasonOf = (e: unknown) => String((e as Error)?.message ?? e).replace(/^[\w-]+: /, "");
/** The lines of a page's console that are told, errors aside. */
const LOGGED = 20;

/** What the builds and the tests say of `project` now, with nothing run. */
export async function knownOf(ctx: Ctx, project: ProjectData) {
  const { registry } = ctx.workspace;
  const errors: Found[] = [];
  const warnings: Found[] = [];
  const { builds } = await ctx.runtime.run(BuildStatus, { project: project.uri });
  const { problems } = await ctx.runtime.run(ListProblems, { project: project.uri });
  // a builder that judges the project (its tests) says the same as the tests below, with less
  const judges = registry.command(ListTests.id)
    ? new Set(builds.filter((b) => b.last).map((b) => b.builder))
    : new Set<string>();
  for (const p of problems) {
    if (judges.has(p.builder)) continue;
    const found: Found = {
      from: builds.find((b) => b.builder === p.builder)?.title ?? p.builder,
      message: p.message,
      ...(p.path ? { uri: p.uri } : {}),
      ...(p.line ? { line: p.line } : {}),
    };
    (p.severity === "error" ? errors : warnings).push(found);
  }
  for (const b of builds) if (b.error) errors.push({ from: b.title, message: b.error });
  let tests: { passed: number; failed: number } | undefined;
  if (judges.size) {
    const { files, passed, failed } = await ctx.runtime.run(ListTests, { project: project.uri });
    if (files.length) tests = { passed, failed };
    for (const file of files)
      for (const test of file.tests)
        for (const f of test.failures ?? [])
          errors.push({
            from: "Tests",
            message: [test.name, f.message, f.diff].filter(Boolean).join("\n"),
            uri: f.path ? childUri(project.uri, f.path) : file.uri,
            ...(f.line ? { line: f.line } : {}),
          });
  }
  return { builds, errors, warnings, tests };
}

/** Builds `project` and tells all of it, with the page of `uri` (none: the one shown). */
export async function check(ctx: Ctx, project: ProjectData, uri?: string): Promise<CheckResult> {
  const { registry } = ctx.workspace;
  const unchecked: string[] = [];
  await ctx.runtime.run(Build, { project: project.uri });
  const { builds, errors, warnings, tests } = await knownOf(ctx, project);
  if (!builds.length) unchecked.push("Nothing builds this project: no builder is of its kind");
  if (builds.some((b) => b.last) && !tests) unchecked.push("The project has no tests");
  let page: PageReport | undefined;
  // a page is there when what writes it worked; the last good one would say nothing of this change
  if (builds.some((b) => !b.last && b.state === "failed"))
    unchecked.push("The page: it shows once the build works");
  else if (builds.length && registry.command(ReadPage.id))
    page = await ctx.runtime
      .run(ReadPage, { project: project.uri, ...(uri ? { uri } : {}) })
      .catch((e) => {
        unchecked.push(`The page: ${reasonOf(e)}`);
        return undefined;
      });
  for (const line of page?.console ?? []) {
    if (line.level !== "error" && line.level !== "warn") continue;
    const { text: message, uri, line: at } = line;
    const found = { from: "Page", message, ...(uri ? { uri } : {}), ...(at ? { line: at } : {}) };
    (line.level === "error" ? errors : warnings).push(found);
  }
  if (page?.busy) unchecked.push("The page still changed when it was read: look at it again");
  const listed = errors.slice(0, MAX_LISTED);
  const also = warnings.slice(0, MAX_LISTED - listed.length);
  return {
    project: project.uri,
    ok: !errors.length,
    errors: listed,
    warnings: also,
    more: errors.length + warnings.length - listed.length - also.length,
    ...(tests ? { tests } : {}),
    ...(page
      ? {
          page: {
            path: page.path,
            text: page.text.slice(0, MAX_SHOWN),
            console: page.console
              .filter((l) => l.level !== "error" && l.level !== "warn")
              .slice(-LOGGED)
              .map((l) => l.text),
          },
        }
      : {}),
    unchecked,
  };
}
