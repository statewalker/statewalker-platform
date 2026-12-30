// What a previewed page shows, for an agent (statewalker/statewalker-root#1172). An agent has no
// page: its user's own shows the preview, and tells. `ReadPage` writes what it asks for in that
// view's data (`asked`); the panel shows the project and the page, waits for the last build's to have
// loaded and be still, and answers with the view's action `told`. Only the view's own member sees the
// request and may answer it: the view is served to them alone.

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
import { StatFile } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { type PageReport, PREVIEW_TYPE, previewView, ReadPage } from "./api.js";
import { pageOf, projectFor, watch } from "./views.js";

/** How long the page may take to load and tell, in ms: more than it waits to be still. */
const WAIT = 15_000;

interface Waiting {
  view: string;
  answer(report: PageReport): void;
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
  if (request?.view !== view || (loaded ?? 0) !== (version ?? 0)) return false;
  // the page is the user's own code: only what a report holds is taken from it
  if (validate(ReadPage.output as object, told).length) return false;
  all.delete(String(id));
  request.answer(told as unknown as PageReport);
  return true;
}

/** What the user's preview shows of a project, or of the page a file becomes. */
export async function readPage(ctx: Ctx, user: string, given: { project?: string; uri?: string }) {
  const { workspace, caller } = ctx;
  let path: string | undefined;
  let name = given.project;
  if (given.uri) {
    if (caller) ctx.get(Access).assert(given.uri, "read", { caller });
    const found = workspace.registry.has(Pages.id)
      ? await workspace.require(Pages).of(given.uri)
      : undefined;
    if (!found) return fail(ReadPage, "no-page", { uri: given.uri });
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
    return fail(ReadPage, "no-project", { project: name ?? inFront ?? "" });
  }
  const output = childUri(project.uri, outputFolder(project));
  // what the preview shows is the output folder's: one hidden from agents is not read through a page
  if (caller) ctx.get(Access).assert(output, "read", { caller });
  const built = (await ctx.runtime.run(StatFile, { uri: output })).exists;
  if (!built && !(await pageOf(ctx, project))?.file)
    return fail(ReadPage, "not-built", { project: project.name });

  const views = ctx.get(Views);
  if (!views.connections(user)) return fail(ReadPage, "not-open", {});
  const view = previewView(user);
  const open = await views.get(view);
  const pinned = open?.fields.pinned;
  if (pinned && pinned !== project.uri)
    return fail(ReadPage, "pinned", { project: String(open?.data.name || pinned) });
  if (!open) {
    await views.open({ id: view, type: PREVIEW_TYPE, params: user ? { user } : {} });
    watch(workspace, view, "");
  }
  const id = crypto.randomUUID();
  const all = waitingOf(workspace);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = new Promise<PageReport | undefined>((done) => {
      all.set(id, { view, answer: done });
      timer = setTimeout(() => done(undefined), WAIT);
    });
    await views.update(view, { asked: { id, project: project.uri, ...(path ? { path } : {}) } });
    const report = await answer;
    if (report) return report;
    // no page is to answer it later
    await views.update(view, { asked: null }).catch(() => {});
    return fail(ReadPage, "no-answer", {});
  } finally {
    clearTimeout(timer);
    all.delete(id);
  }
}
