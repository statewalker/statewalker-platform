// The Problems view (statewalker/statewalker-root#859): a member's (`params.user`, the runtime's
// view hub serves it to that member alone), its data filled as that member through the commands
// (their access holds: the projects they see, the problems of files they read), by the Show
// command and by every action, which run with the member's connection as caller. Its `load` runs
// as the runtime and sets only the labels and the builds' version. When a build moves on, the
// builds announce `BuildsChanged` (ADR fragment-declaration-api): the view reloads, its `stale`
// moves on, and its panel reads it again as its member: that is the builds' status and progress.

import {
  type CommandToken,
  type Ctx,
  FailedCommands,
  Projects,
  pathIn,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { ProjectChanges } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  Build,
  BuildStatus,
  BuildsChanged,
  CHECKS,
  CleanBuild,
  FIXES,
  ListProblems,
  PROBLEMS_PANEL,
  PROBLEMS_TYPE,
  PROBLEMS_VIEW_PREFIX,
  ProblemsChanged,
  type ProjectProblem,
  problemsView,
} from "./api.js";
import { buildsOf } from "./builds.js";
import { TEXTS } from "./texts.js";

/** What such a command answers of a file, as far as it shows here. */
interface Diagnostic {
  line: number;
  column: number;
  severity: string;
  message: string;
}

const check = (id: string) =>
  ({ kind: "command", id }) as CommandToken<{ uri: string }, { diagnostics?: Diagnostic[] }>;

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

/** The command that asks for help with a project (`FIXES`), if the application has one. */
const fixer = ({ registry }: Workspace) =>
  registry
    .commands()
    .map(({ id }) => id)
    .find((id) => registry.command(id)?.tags?.includes(FIXES));

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(TEXTS).map(async ([k, english]) => [k, await ctx.t(k, english)] as const),
    ),
  );
}

/** The files open in the caller's editors that hold problems of their own, builds aside: what the
 * commands tagged `code.problems` (a language's fragment) answer for each file as it is saved. */
async function inEditors(ctx: Ctx, builds: ProjectProblem[]): Promise<ProjectProblem[]> {
  const { workspace, caller } = ctx;
  const { registry } = workspace;
  const checks = registry
    .commands()
    .map(({ id }) => id)
    .filter((id) => registry.command(id)?.tags?.includes(CHECKS));
  if (!checks.length) return [];
  const user = caller ? ctx.runtime.principal({ caller }).user : undefined;
  const files = new Set<string>();
  const views = workspace.require(Views);
  for (const id of await views.list()) {
    const params = (await views.get(id))?.params as { uri?: unknown; user?: string } | undefined;
    if (typeof params?.uri === "string" && (!params.user || params.user === user))
      files.add(params.uri);
  }
  // what a build reported at the same place is not said twice
  const known = new Set(builds.map((p) => `${p.uri}:${p.line}`));
  const projects = registry.has(Projects.id)
    ? await ctx.get(Projects).list(caller ? { caller } : {})
    : [];
  const found = await Promise.all(
    [...files].flatMap((uri) =>
      checks.map(async (id): Promise<ProjectProblem[]> => {
        const project = projects.find((p) => uri.startsWith(`${p.uri}/`))?.uri ?? "";
        // a file the caller may not read, or none any more, has no problems to show
        const { diagnostics = [] } = await ctx.runtime
          .run(check(id), { uri })
          .catch(() => ({ diagnostics: [] as Diagnostic[] }));
        return diagnostics
          .filter((d) => d.severity !== "info" && !known.has(`${uri}:${d.line}`))
          .map(({ line, column, severity, message }) => ({
            builder: "",
            project,
            uri,
            path: (project && pathIn(project, uri)) || uri,
            line,
            column,
            severity: severity as ProjectProblem["severity"],
            message,
          }));
      }),
    ),
  );
  return found.flat();
}

/** The workspaces whose editors and files the open Problems views follow, and how often they
 * moved on. */
const moves = new WeakMap<Workspace, { n: number }>();

/** Follows the editors a page brings to the front and the files changed: the open Problems views
 * reload, once per batch. The runtime's own subscriptions, one set per workspace. */
function follow(workspace: Workspace): { n: number } {
  let moved = moves.get(workspace);
  if (moved) return moved;
  moved = { n: 0 };
  moves.set(workspace, moved);
  const { registry } = workspace;
  const views = workspace.require(Views);
  const counted = moved;
  workspace.onPublish((change) => {
    if (change === ProblemsChanged.id) counted.n++;
  });
  const move = async (about: (uris: Set<string>) => boolean) => {
    const open = await views.list();
    const problems = open.filter((id) => id.startsWith(PROBLEMS_VIEW_PREFIX));
    if (!problems.length) return;
    const params = await Promise.all(open.map(async (id) => (await views.get(id))?.params));
    if (!about(new Set(params.map((p) => String((p as { uri?: unknown })?.uri ?? ""))))) return;
    counted.n++;
    await Promise.all(problems.map((id) => views.reload(id)));
  };
  const quietly = (about: (uris: Set<string>) => boolean) => void move(about).catch(() => {});
  // a command failed, or was taken off the list
  if (registry.has(FailedCommands.id))
    workspace.require(FailedCommands).subscribe(() => quietly(() => true));
  if (registry.has(ProjectChanges.id))
    workspace
      .require(ProjectChanges)
      .subscribe(({ uris }) => quietly((open) => uris.some((uri) => open.has(uri))));
  if (registry.has(Workbench.id))
    workspace.require(Workbench).onActive((id) => {
      if (!id.startsWith(PROBLEMS_VIEW_PREFIX)) quietly(() => true);
    });
  return moved;
}

/** The view's data, read as the context's caller. */
export async function dataOf(ctx: Ctx): Promise<Record<string, unknown>> {
  const run = ctx.runtime.run.bind(ctx.runtime);
  const [{ builds }, { problems }] = await Promise.all([
    // one that failed (the workspace is being replaced) leaves what is shown, or unread
    run(BuildStatus, {}).catch(() => ({ builds: undefined })),
    run(ListProblems, {}).catch(() => ({ problems: [] as ProjectProblem[] })),
  ]);
  const open = await inEditors(ctx, problems).catch(() => []);
  const { workspace, caller } = ctx;
  const failures = workspace.registry.has(FailedCommands.id)
    ? workspace.require(FailedCommands).list(caller ? { caller } : {})
    : [];
  return { ...(builds && { builds }), problems: [...problems, ...open], failures, error: "" };
}

/** Opens (or brings back) the caller's Problems view, filled as the caller. */
export async function showProblems(ctx: Ctx, user: string): Promise<string> {
  const views = ctx.get(Views);
  const id = problemsView(user);
  const surfaceId = await views.open({ id, type: PROBLEMS_TYPE, params: user ? { user } : {} });
  await views.update(id, await dataOf(ctx));
  return surfaceId;
}

export const views = () => {
  /** Runs an action's command as the member, then reads the view again as them; a refusal shows
   * as `error`. */
  const acting =
    (fn: (ctx: Ctx, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      let error = "";
      try {
        await fn(ctx, (input ?? {}) as Record<string, unknown>);
      } catch (e) {
        error = failure(e);
      }
      Object.assign(object.data, await dataOf(ctx));
      if (error) object.data.error = error;
    };
  return [
    viewType({
      type: PROBLEMS_TYPE,
      title: "Problems",
      icon: "alert",
      on: [BuildsChanged, ProblemsChanged],
      data: ["title", "labels", "builds", "problems", "failures", "error", "stale", "fixes"],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        object.data.labels = labels;
        object.data.title = labels["view.title"];
        object.data.fixes = !!fixer(ctx.workspace);
        // the builds, or the files open in editors, moved on since its panel read it (as its member): it reads it again
        const version = buildsOf(ctx.workspace).version + follow(ctx.workspace).n;
        if (version) object.data.stale = version;
      },
      components: () => [{ id: "root", component: PROBLEMS_PANEL }],
      // it reads as its member
      readerActions: ["refresh", "dismiss"],
      actions: {
        refresh: acting(async () => {}),
        // takes a command that failed off the caller's own list
        dismiss: acting(async ({ workspace, caller }, { id }) => {
          if (caller && workspace.registry.has(FailedCommands.id))
            workspace.require(FailedCommands).clear({ caller, ...(id ? { id: String(id) } : {}) });
        }),
        build: acting((ctx, { project, builder, full }) =>
          ctx.runtime.run(Build, {
            project: String(project),
            ...(builder ? { builder: String(builder) } : {}),
            ...(full ? { full: true } : {}),
          }),
        ),
        fix: acting(async (ctx, { project }) => {
          const id = fixer(ctx.workspace);
          if (id)
            await ctx.runtime.run(
              { kind: "command", id } as CommandToken<{ project: string }, unknown>,
              {
                project: String(project),
              },
            );
        }),
        clean: acting((ctx, { project, builder }) =>
          ctx.runtime.run(CleanBuild, {
            project: String(project),
            ...(builder ? { builder: String(builder) } : {}),
          }),
        ),
      },
    }),
  ];
};
