// What a previewed page shows, for an agent (statewalker/statewalker-root#1172). An agent has no
// page: its user's own shows the preview, and tells. `ReadPage` writes what it asks for in that
// view's data (`asked`); the panel shows the project and the page, waits for the last build's to have
// loaded and be still, and answers with the view's action `told`. Only the view's own member sees the
// request and may answer it: the view is served to them alone. `UsePage` goes the same way with its
// steps (statewalker/statewalker-root#1239): one page of the user's takes them (`took`), and they can
// stop it (`stopped`), which holds until they allow it again.

import {
  Access,
  type Ctx,
  childUri,
  fail,
  type ProjectData,
  Views,
  validate,
  type Workspace,
} from "@statewalker/core.sdk";
import { outputFolder, Pages } from "@statewalker/fragment.build/api";
import { ProjectFiles, StatFile } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  type PageReport,
  type PageStep,
  type PageUsed,
  PREVIEW_TYPE,
  previewView,
  ReadPage,
  UsePage,
} from "./api.js";
import { answeringFiles, pageOf, projectFor, watch } from "./views.js";

/** How long the page may take to load and tell, in ms: more than it waits to be still. */
const WAIT = 15_000;
/** And how long it may take for the steps of an agent, each seen by the person. */
const WAIT_STEPS = 60_000;
/** After how long with no answer the preview comes to the front: no page may draw it, as it is in
 * another place of the application, or closed there. */
const UNSEEN = 2_000;

/** Both fail with the same errors where there is no page. */
type OnPage = typeof ReadPage | typeof UsePage;
type Told = PageReport | PageUsed;
interface Waiting {
  view: string;
  command: OnPage;
  answer(told: Told | "stopped"): void;
}
/** The requests with no answer yet, by their id. */
const waiting = new WeakMap<Workspace, Map<string, Waiting>>();
const waitingOf = (workspace: Workspace) => {
  const all = waiting.get(workspace) ?? new Map<string, Waiting>();
  waiting.set(workspace, all);
  return all;
};

/** Takes what a page told: whether it answers a request of `view`. A page that a newer build
 * (`version`) made old does not: it loads again, and tells again. */
export function heard(
  workspace: Workspace,
  view: string,
  input: Record<string, unknown>,
  version: unknown,
): boolean {
  const { id, version: loaded, ...told } = input;
  const all = waitingOf(workspace);
  const request = all.get(String(id));
  if (request?.view !== view) return false;
  // (what steps did is told once: they are not done again for a newer build)
  if (request.command === ReadPage && (loaded ?? 0) !== (version ?? 0)) return false;
  // the page is the user's own code: only what a report holds is taken from it
  if (validate(request.command.output as object, told).length) return false;
  all.delete(String(id));
  request.answer(told as unknown as Told);
  return true;
}

/** The previews whose members keep agents from using the page: one that is closed and opened again
 * still does, while the runtime is awake. */
const barred = new WeakMap<Workspace, Set<string>>();
export const isBarred = (workspace: Workspace, view: string) => !!barred.get(workspace)?.has(view);
export function bar(workspace: Workspace, view: string, on: boolean) {
  const all = barred.get(workspace) ?? new Set<string>();
  barred.set(workspace, all);
  if (on) all.add(view);
  else all.delete(view);
}

/** The user stopped the steps that `view` was asked for. */
export function stopped(workspace: Workspace, view: string) {
  const all = waitingOf(workspace);
  for (const [id, request] of all)
    if (request.view === view && request.command === UsePage) {
      all.delete(id);
      request.answer("stopped");
    }
}

/** The calls of agents that use a page, also those that wait for their turn. */
interface Using {
  view: string;
  steps: string;
  /** Its turn was stopped: it does nothing more. */
  over?: true;
  /** Ends it, while a page has its steps. */
  end?(): void;
}
const using = new WeakMap<Workspace, Set<Using>>();
/** Ends the calls of `user`'s agent for these steps: its turn was stopped. Others may follow. */
export function endSteps(workspace: Workspace, user: string, steps: PageStep[]) {
  const asked = JSON.stringify(steps);
  for (const call of using.get(workspace) ?? [])
    if (call.view === previewView(user) && call.steps === asked) {
      call.over = true;
      call.end?.();
    }
}

/** The requests of one view come one after another: it holds one at a time. */
const asking = new WeakMap<Workspace, Map<string, Promise<unknown>>>();
function inTurn<T>(workspace: Workspace, view: string, run: () => Promise<T>): Promise<T> {
  const views = asking.get(workspace) ?? new Map<string, Promise<unknown>>();
  asking.set(workspace, views);
  const mine = (views.get(view) ?? Promise.resolve()).then(run, run);
  const settled = mine
    .catch(() => {})
    .then(() => {
      if (views.get(view) === settled) views.delete(view);
    });
  views.set(view, settled);
  return mine;
}

/** Refuses while the page may show what is hidden from the caller and not from `user`, whose browser
 * loads it: a file of the output, or one that a fragment answers from. Any file counts, since a page
 * shows what its scripts load, and its address may be no file's. */
async function assertAllSeen(
  ctx: Ctx,
  command: OnPage,
  user: string,
  project: ProjectData,
  output: string,
) {
  const { workspace, caller } = ctx;
  if (!caller) return;
  const all = ctx.get(Access);
  const mine = all.of({ caller });
  const theirs = all.ofMember?.(user);
  const hidden = (uri: string) => mine(uri) === "hidden" && theirs?.(uri) !== "hidden";
  const refuse = () => fail(command, "hidden", { project: project.name });
  if ((await answeringFiles(workspace, project)).some(hidden)) refuse();
  const { mount, path } = workspace.resource(output);
  const { files } = mount.require(ProjectFiles);
  if (!(await files.exists(`/${path}`))) return;
  for await (const e of files.list(`/${path}`, { recursive: true }))
    if (hidden(childUri(mount.root, e.path.replace(/^\/+/, "")))) refuse();
}

/** What the user's preview shows of a project, or of the page a file becomes. */
export const readPage = (
  ctx: Ctx,
  user: string,
  { controls, ...given }: { project?: string; uri?: string; controls?: boolean },
) => onPage(ctx, ReadPage, user, given, controls ? { controls: true } : {}) as Promise<PageReport>;

/** Refuses while the user keeps agents from using the page. */
async function assertAllowed({ workspace }: Ctx, user: string) {
  const view = previewView(user);
  const open = await workspace.require(Views).get(view);
  if (open?.fields.barred || isBarred(workspace, view)) fail(UsePage, "stopped", {});
}

/** Has the user's preview carry out `steps` on the page of a project. */
export async function usePage(
  ctx: Ctx,
  user: string,
  { steps, ...given }: { project?: string; steps: PageStep[] },
): Promise<PageUsed> {
  const calls = using.get(ctx.workspace) ?? new Set<Using>();
  using.set(ctx.workspace, calls);
  const call: Using = { view: previewView(user), steps: JSON.stringify(steps) };
  calls.add(call);
  try {
    return (await onPage(ctx, UsePage, user, given, { steps }, call)) as PageUsed;
  } finally {
    calls.delete(call);
  }
}

/** Asks for the page of a project, or the one a file becomes, once it is sure that it shows nothing
 * hidden from the caller. */
async function onPage(
  ctx: Ctx,
  command: OnPage,
  user: string,
  given: { project?: string; uri?: string },
  more: { controls?: true; steps?: PageStep[] },
  call?: Using,
): Promise<Told> {
  const { workspace, caller } = ctx;
  let path: string | undefined;
  let name = given.project;
  if (given.uri) {
    if (caller) ctx.get(Access).assert(given.uri, "read", { caller });
    const found = workspace.registry.has(Pages.id)
      ? await workspace.require(Pages).of(given.uri)
      : undefined;
    if (!found) return fail(command, "no-page", { uri: given.uri });
    name = found.project;
    path = `/${found.page}`;
  }
  const inFront = workspace.registry.has(Workbench.id)
    ? workspace.require(Workbench).projectOf(user)
    : undefined;
  let project: ProjectData;
  try {
    project = await projectFor(ctx, name ?? inFront);
  } catch {
    return fail(command, "no-project", { project: name ?? inFront ?? "" });
  }
  const output = childUri(project.uri, outputFolder(project));
  // what the preview shows is the output folder's: one hidden from agents is not read through a page
  if (caller) ctx.get(Access).assert(output, "read", { caller });
  const built = (await ctx.runtime.run(StatFile, { uri: output })).exists;
  if (!built && !(await pageOf(ctx, project))?.file)
    return fail(command, "not-built", { project: project.name });
  await assertAllSeen(ctx, command, user, project, output);
  const report = await inTurn(workspace, previewView(user), () =>
    told(ctx, command, user, project, { ...(path ? { path } : {}), ...more }, call),
  );
  // a build may have written meanwhile
  await assertAllSeen(ctx, command, user, project, output);
  return report;
}

/** Asks the user's preview, opened if it is not, and waits for its answer. */
async function told(
  ctx: Ctx,
  command: OnPage,
  user: string,
  project: ProjectData,
  more: { path?: string; controls?: true; steps?: PageStep[] },
  call?: Using,
): Promise<Told> {
  const { workspace } = ctx;
  const views = ctx.get(Views);
  if (!views.connections(user)) return fail(command, "not-open", {});
  const view = previewView(user);
  // (asked again here: it may have waited for its turn)
  if (more.steps) await assertAllowed(ctx, user);
  const open = await views.get(view);
  const pinned = open?.fields.pinned;
  if (pinned && pinned !== project.uri)
    return fail(command, "pinned", { project: String(open?.data.name || pinned) });
  if (!open) {
    await views.open({ id: view, type: PREVIEW_TYPE, params: user ? { user } : {} });
    watch(workspace, view, "");
  }
  if (call?.over) return fail(UsePage, "stopped", {});
  const id = crypto.randomUUID();
  const all = waitingOf(workspace);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unseen = setTimeout(async () => {
    // a page that takes its steps draws it
    const now = await views.get(view).catch(() => undefined);
    const drawn = !!(now?.data.asked as { by?: string } | undefined)?.by;
    if (!drawn && all.has(id) && workspace.registry.has(Workbench.id))
      workspace.require(Workbench).focus(view, { user });
  }, UNSEEN);
  try {
    const answer = new Promise<Told | "stopped" | undefined>((done) => {
      all.set(id, { view, command, answer: done });
      if (call) call.end = () => done("stopped");
      timer = setTimeout(() => done(undefined), more.steps ? WAIT_STEPS : WAIT);
    });
    await views.update(view, { asked: { id, project: project.uri, ...more } });
    const report = await answer;
    if (report && report !== "stopped") return report;
    // no page is to go on with it, or to answer it later
    await views.update(view, { asked: null }).catch(() => {});
    if (report) return fail(UsePage, "stopped", {});
    return fail(command, "no-answer", {});
  } finally {
    clearTimeout(timer);
    clearTimeout(unseen);
    all.delete(id);
  }
}
