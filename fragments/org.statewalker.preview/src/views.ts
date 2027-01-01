// The preview view (statewalker/statewalker-root#859): a member's (`params.user`, the runtime's
// view hub serves it to that member alone), its data filled as that member: the projects they
// see, and whether the shown project's output folder holds anything they may read. Its `load`
// runs as the runtime and sets only the labels and the tab's title (the type's, "Preview", with
// the project's name). When the change stream touches the output folder (a build wrote it), the
// view's `version` moves on and its panel reloads the frame: the runtime says only when, the page
// reads the files as its member. The command and the actions read as their caller (`ctx.get`);
// the change stream's subscription is the runtime's, one per workspace for every open preview.

import {
  Access,
  type Ctx,
  changeWhen,
  childUri,
  type ProjectData,
  Projects,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError, notHeldToPart } from "@statewalker/core.sdk/access";
import {
  Build,
  BuildStatus,
  BuildsChanged,
  ListProblems,
  outputFolder,
  Pages,
} from "@statewalker/fragment.build/api";
import { PointAt } from "@statewalker/fragment.chat/api";
import { ProjectChanges, StatFile } from "@statewalker/system.files/api";
import { ProjectChosen, Workbench, type WorkbenchApi } from "@statewalker/system.workbench/api";
import {
  PageChanged,
  PREVIEW_PANEL,
  PREVIEW_TYPE,
  type PreviewPage,
  PreviewSource,
  type PreviewSourceSpec,
  pageView,
  previewView,
  sessionName,
} from "./api.js";
import { bar, heard, isBarred, stopped } from "./reading.js";
import { STEP_TEXTS } from "./steps.js";
import { TEXTS } from "./texts.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  const entries = Object.entries({ ...TEXTS, ...STEP_TEXTS });
  const texts = await Promise.all(entries.map(([k, english]) => ctx.t(k, english)));
  return Object.fromEntries(entries.map(([k], i) => [k, texts[i] as string]));
}

/** The projects the caller sees. None of an agent held to a part of it: a page is made of the whole
 * project. */
async function visible(ctx: Ctx): Promise<ProjectData[]> {
  const { workspace, caller } = ctx;
  if (!workspace.registry.has(Projects.id)) return [];
  return notHeldToPart(ctx, await ctx.get(Projects).list(caller ? { caller } : {}));
}

/** The project a name or URI names among those the caller sees (a 404 else); none named, the
 * first. */
export async function projectFor(ctx: Ctx, name?: string): Promise<ProjectData> {
  const projects = await visible(ctx);
  const wanted = name?.replace(/\/+$/, "");
  const found = wanted ? projects.find((p) => p.name === wanted || p.uri === wanted) : projects[0];
  if (!found) throw new AuthError(404, wanted ? `No project "${wanted}"` : "No project to preview");
  return found;
}

/** The workbench, where the application has one: it knows the project a member works in. */
const workbench = ({ workspace }: Ctx): WorkbenchApi | undefined =>
  workspace.registry.has(Workbench.id) ? workspace.require(Workbench) : undefined;

/** The project a preview shows when none is named: the one it stays on (`pinned`), the one its
 * member works in, the one it shows (`shown`), or the first; undefined when they see none. */
async function followed(
  ctx: Ctx,
  user: string,
  { pinned, shown }: { pinned?: unknown; shown?: unknown } = {},
): Promise<ProjectData | undefined> {
  const projects = await visible(ctx);
  const wanted = [pinned, workbench(ctx)?.projectOf(user), shown];
  for (const uri of wanted) {
    const found = uri ? projects.find((p) => p.uri === uri) : undefined;
    if (found) return found;
  }
  return projects[0];
}

/** How many errors of a build the view shows: the Problems view has them all. */
const SHOWN = 5;

/** Where the project's builds stand, read as the caller: one runs, or failed, and its errors. */
async function buildsOf(ctx: Ctx, project: string): Promise<Record<string, unknown>> {
  const none = { building: false, ended: false, failed: "", problems: [] };
  if (!project || !ctx.workspace.registry.command(BuildStatus.id)) return none;
  const all = await ctx.runtime.run(BuildStatus, { project }).catch(() => ({ builds: [] }));
  // what is shown is what the builders wrote: tests that run or fail after them say nothing of it
  const builds = all.builds.filter((b) => !b.last);
  const building = builds.some((b) => b.state === "queued" || b.state === "running");
  const failed = builds.filter((b) => b.state === "failed");
  const ended = builds.length > 0 && builds.every((b) => b.state === "ok");
  if (!failed.length) return { ...none, building, ended };
  const { problems } = await ctx.runtime
    .run(ListProblems, { project })
    .catch(() => ({ problems: [] }));
  return {
    building,
    ended,
    failed: failed.map((b) => b.error).find(Boolean) ?? "failed",
    problems: problems
      .filter((p) => p.severity === "error" && builds.some((b) => b.builder === p.builder))
      .slice(0, SHOWN)
      .map(({ uri, path, line, message }) => ({ uri, path, line, message })),
  };
}

/** The files the fragments' own pages for `project` are answered from, whoever may read them. */
export async function answeringFiles(workspace: Workspace, project: ProjectData) {
  const uris: string[] = [];
  for (const provider of workspace.registry.match(workspace, PreviewSource.id)) {
    const source = provider.create(workspace) as PreviewSourceSpec | undefined;
    const { file, files = {} } = (await source?.page(project)) ?? {};
    uris.push(...(file ? [file] : []), ...Object.values(files));
  }
  return uris;
}

/** The page a fragment answers itself for `project`, and that fragment, when the caller may read
 * the file that answers. */
export async function pageOf(
  ctx: Ctx,
  project: ProjectData | undefined,
): Promise<(PreviewPage & { fragment: string }) | null> {
  const { workspace, caller } = ctx;
  if (!project) return null;
  for (const provider of workspace.registry.match(workspace, PreviewSource.id)) {
    const source = provider.create(workspace) as PreviewSourceSpec | undefined;
    const page = await source?.page(project);
    if (!page || !provider.source) continue;
    const access = ctx.get(Access).of(caller ? { caller } : {});
    const { file, files = {}, ...rest } = page;
    const seen = Object.entries(files).filter(([, uri]) => access(uri) !== "hidden");
    const own = file && access(file) !== "hidden" ? { file } : {};
    if (!own.file && !seen.length) continue;
    return { ...rest, ...own, files: Object.fromEntries(seen), fragment: provider.source };
  }
  return null;
}

/** The page that the file `uri` becomes, by its address in its project's site. */
async function pageAt(ctx: Ctx, uri: string) {
  const found = await ctx.workspace.require(Pages).of(uri);
  if (!found) return undefined;
  const only = `/${found.page.split("/").map(encodeURIComponent).join("/")}`;
  return { project: await projectFor(ctx, found.project), only };
}

/** The view's data for `user`'s preview of `project`, read as the scope's caller; for a view of one
 * `file`, with its address (`only`). */
export async function dataOf(
  ctx: Ctx,
  user: string,
  project: ProjectData,
  file?: string,
  only = "",
): Promise<Record<string, unknown>> {
  const output = childUri(project.uri, outputFolder(project));
  const answers = await pageOf(ctx, project);
  // the preview is the output folder's: a caller who may not read it is refused (404 where it is
  // hidden from them), whatever they see of the project
  if (ctx.caller && (file || !answers))
    ctx.get(Access).assert(output, "read", { caller: ctx.caller });
  const projects = (await visible(ctx)).map((p) => ({ uri: p.uri, name: p.name }));
  const stat = await ctx.runtime
    .run(StatFile, { uri: output })
    .catch(() => ({ exists: false }) as const);
  // a file's own page is the output's, whoever answers for the project: what it asks the project's
  // scripts is theirs to answer
  const page = file && !stat.exists ? null : answers;
  return {
    project: project.uri,
    name: project.name,
    projects,
    output,
    built: stat.exists,
    page,
    // two frames of one page can't answer for one origin: a file's own page has its own
    only,
    session: sessionName(ctx.workspace.id, user, file ?? project.uri),
    error: "",
    ...(await buildsOf(ctx, project.uri)),
  };
}

/** Whether `uri` says which projects there are: a manifest, or its folder. */
const isManifest = (uri: string) => /\/\.project(\/manifest\.json)?$/.test(uri);

/** What the page has to do for the files a build wrote: load again (`version`), or only its style
 * sheets (`styles`); nothing for source maps alone, which only a debugger reads. */
function movedBy(uris: string[], seq: number) {
  const read = uris.filter((u) => !u.endsWith(".map"));
  if (!read.length) return {};
  return read.every((u) => u.endsWith(".css")) ? { styles: seq } : { version: seq };
}

/** The open previews per workspace (view id -> its output folder, "" while it shows no project),
 * and the change stream's subscription that moves their `version` or `styles` on (the output was written) and
 * their `stale` (a project came or went: the panel reads the list again as its member): the
 * runtime's own, shared by every member's preview, so it reaches the change stream and the views
 * as the runtime. */
const open = new WeakMap<Workspace, Map<string, string>>();

export function watch(workspace: Workspace, id: string, output: string) {
  let views = open.get(workspace);
  if (!views) {
    views = new Map();
    open.set(workspace, views);
    if (workspace.registry.has(ProjectChanges.id)) {
      const known = views;
      workspace.require(ProjectChanges).subscribe((batch) => {
        const projects = batch.uris.some(isManifest);
        for (const [view, at] of known) {
          const written = at ? batch.uris.filter((u) => u === at || u.startsWith(`${at}/`)) : [];
          // a folder above the project moved away or was removed, and the project with it
          const gone = !!at && batch.uris.some((u) => at.startsWith(`${u}/`));
          if (!written.length && !projects && !gone) continue;
          workspace
            .require(Views)
            .update(view, {
              ...(written.length ? { ...movedBy(written, batch.seq), built: true } : {}),
              ...(projects || gone ? { stale: batch.seq } : {}),
            })
            .catch(() => known.delete(view)); // closed meanwhile
        }
      });
    }
  }
  views.set(id, output);
}

/** Opens (or brings back) the caller's preview, of `project`, filled as the caller. With no
 * project named and none the caller sees yet (an application's layout opens it first), the
 * view opens saying so, and its Refresh shows the first one once it exists
 * (statewalker-platform#395); a project named and not seen is a 404. */
export async function showPreview(ctx: Ctx, user: string, name?: string) {
  const views = ctx.get(Views);
  const id = previewView(user);
  const pinned = (await views.get(id))?.fields.pinned;
  const project = name ? await projectFor(ctx, name) : await followed(ctx, user, { pinned });
  if (!project) {
    const surfaceId = await views.open({ id, type: PREVIEW_TYPE, params: user ? { user } : {} });
    await views.update(id, {
      project: "",
      name: "",
      projects: [],
      built: false,
      page: null,
      error: "",
    });
    watch(ctx.workspace, id, "");
    return surfaceId;
  }
  if (name && !pinned) workbench(ctx)?.workOn(project.uri, user);
  const surfaceId = await views.open({ id, type: PREVIEW_TYPE, params: user ? { user } : {} });
  const data = await dataOf(ctx, user, project);
  // one that stays on a project stays on the one asked for
  await views.update(id, { ...data, ...(name && pinned ? { pinned: project.uri } : {}) });
  watch(ctx.workspace, surfaceId, String(data.output));
  return surfaceId;
}

/** Opens the caller's view of the page that the file `uri` becomes; undefined when it becomes none. */
export async function showPage(ctx: Ctx, user: string, uri: string): Promise<string | undefined> {
  if (ctx.caller) ctx.get(Access).assert(uri, "read", { caller: ctx.caller });
  const found = await pageAt(ctx, uri);
  if (!found) return undefined;
  const { project, only } = found;
  const data = await dataOf(ctx, user, project, uri, only);
  const views = ctx.get(Views);
  const surfaceId = await views.open({
    id: pageView(user, uri),
    type: PREVIEW_TYPE,
    params: { ...(user ? { user } : {}), file: uri },
  });
  // it stays on the project of its file
  await views.update(surfaceId, { ...data, pinned: project.uri });
  watch(ctx.workspace, surfaceId, String(data.output));
  return surfaceId;
}

/** How often the builds and the pages of a workspace moved on, counted from a time: more than in any wake before. */
const moves = new WeakMap<Workspace, { n: number }>();
function movesOf(workspace: Workspace) {
  let known = moves.get(workspace);
  if (!known) {
    const counted = { n: Date.now() };
    known = counted;
    moves.set(workspace, counted);
    workspace.onPublish((change) => {
      if (change === BuildsChanged.id || change === PageChanged.id) counted.n++;
    });
  }
  return known;
}

/** Whether `run` ends before any build moves on. One that is refused before throws here. */
async function endsFirst(workspace: Workspace, run: Promise<unknown>): Promise<boolean> {
  let stop = () => {};
  const moved = new Promise<boolean>((resolve) => {
    stop = workspace.onPublish((change) => {
      if (change === BuildsChanged.id) resolve(false);
    });
  });
  return Promise.race([run.then(() => true), moved]).finally(() => stop());
}

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

export const views = () => {
  const userOf = (object: ActionContext["object"]) =>
    String((object.params as { user?: string } | undefined)?.user ?? "");
  /** The file whose page it shows, for a view of one. */
  const fileOf = (object: ActionContext["object"]) =>
    (object.params as { file?: string } | undefined)?.file;
  /** Runs an action as the member, then reads the view again as them; a refusal shows as
   * `error`. */
  const acting =
    (fn: (ctx: Ctx, project: string, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      const given = (input ?? {}) as Record<string, unknown>;
      const name = String(given.project ?? object.data.project ?? "");
      let error = "";
      try {
        await fn(ctx, name, given);
        const file = fileOf(object);
        const at = file ? await pageAt(ctx, file) : undefined;
        const project = at?.project ?? (await projectFor(ctx, name));
        const data = await dataOf(ctx, userOf(object), project, file, at?.only);
        Object.assign(object.data, data);
        watch(ctx.workspace, object.id, String(data.output));
      } catch (e) {
        error = failure(e);
      }
      object.data.error = error;
    };
  const shows = acting(async () => {});
  /** Shows the project the view follows, read as its member. */
  const follow = async ({ object, ctx }: Pick<ActionContext, "object" | "ctx">) => {
    // a file's own view shows its page, whatever its member works in
    const file = fileOf(object);
    const page = file ? await pageAt(ctx, file) : undefined;
    const at = { pinned: object.fields.pinned, shown: object.data.project };
    const shown = page?.project ?? (await followed(ctx, userOf(object), at));
    const none = {
      project: "",
      name: "",
      projects: [],
      output: "",
      built: false,
      page: null,
      error: "",
    };
    const data = shown ? await dataOf(ctx, userOf(object), shown, file, page?.only) : none;
    Object.assign(object.data, data);
    watch(ctx.workspace, object.id, String(data.output));
  };
  return [
    viewType({
      type: PREVIEW_TYPE,
      title: "Preview",
      icon: "play",
      // the project it stays on, whatever its member works in ("" or none: it follows them)
      // and whether they keep agents from using its page
      fields: ["pinned", "barred"],
      on: [
        BuildsChanged,
        PageChanged,
        changeWhen(ProjectChosen, ({ user }, params) => user === (params.user ?? "")),
      ],
      data: [
        "title",
        "labels",
        "project",
        "name",
        "projects",
        "output",
        "built",
        "page",
        "session",
        "only",
        "version",
        "styles",
        "builds",
        "building",
        "ended",
        "failed",
        "problems",
        "stale",
        "current",
        "error",
        "asked",
        // whether a chat takes the elements chosen in the page
        "points",
      ],
      async load(object, ctx) {
        const moved = movesOf(ctx.workspace);
        object.data.labels = await labelsOf(ctx);
        if (isBarred(ctx.workspace, object.id)) object.fields.barred = true;
        object.data.points = !!ctx.workspace.registry.command(PointAt.id);
        // when a build moved on, the panel reads where they stand, as its member; its own reading
        // loads the view too, and moves nothing
        object.data.builds = moved.n;
        // the project its member works in: the panel, as them, follows it
        object.data.current = workbench(ctx)?.projectOf(userOf(object)) ?? "";
        // the tab: the type's title (`views.preview`, translated), with the project's name
        if (object.data.name) object.data.title = `${object.data.title}: ${object.data.name}`;
      },
      components: () => [{ id: "root", component: PREVIEW_PANEL }],
      // a viewer's preview follows them too
      readerActions: ["refresh", "builds", "projects", "follow", "project", "pin", "told", "stop"],
      actions: {
        refresh: shows,
        /** Where the builds of the project shown stand, and its page. */
        builds: async ({ object, ctx }: ActionContext) => {
          const { project } = object.data;
          const shown = (await visible(ctx)).find((p) => p.uri === project);
          Object.assign(object.data, await buildsOf(ctx, String(project ?? "")), {
            page: fileOf(object) && !object.data.built ? null : await pageOf(ctx, shown),
          });
        },
        /** The projects changed: the list again, and another project where the one shown is gone. */
        projects: follow,
        /** Its member works in another project, or the view has shown none yet. */
        follow,
        /** Another project: the view shows it from now on, and those that follow its member too,
         * unless it stays on a project of its own. */
        project: async (action: ActionContext) => {
          const { object, ctx } = action;
          await shows(action);
          if (object.data.error) return;
          const uri = String(object.data.project);
          if (object.fields.pinned) object.fields.pinned = uri;
          else workbench(ctx)?.workOn(uri, userOf(object));
        },
        /** What its page shows, for the agent that asked (`ReadPage`). */
        told: async ({ object, input, ctx }: ActionContext) => {
          if (heard(ctx.workspace, object.id, input, object.data.version)) object.data.asked = null;
        },
        /** One page of the member's takes the steps of an agent (`UsePage`): the first that says so,
         * or each that is open would press the button. */
        take: async ({ object, input }: ActionContext) => {
          const asked = object.data.asked as { id: string; steps?: unknown; by?: string } | null;
          if (asked?.steps && asked.id === input.id && !asked.by && typeof input.by === "string")
            object.data.asked = { ...asked, by: input.by.slice(0, 100) };
        },
        /** Ends the steps of an agent and allows no others (`on`), or allows them again. */
        stop: async ({ object, input, ctx }: ActionContext) => {
          object.fields.barred = input.on === true;
          bar(ctx.workspace, object.id, object.fields.barred === true);
          if (!object.fields.barred) return;
          const asked = object.data.asked as { steps?: unknown } | null;
          if (asked?.steps) object.data.asked = null;
          stopped(ctx.workspace, object.id);
        },
        /** Stays on the project shown (`on`), or follows its member again. */
        pin: async (action: ActionContext) => {
          const { object, input } = action;
          object.fields.pinned = input.on === true ? String(object.data.project ?? "") : "";
          await follow(action);
        },
        /** Builds the project now, as the member (who must be allowed to). It answers once the
         * build is under way: the view takes no change and no other action until an action ends, and
         * a build can take minutes. */
        build: async (action: ActionContext) => {
          const { id } = action.object;
          const views = action.ctx.get(Views);
          await acting(async (ctx, project) => {
            if (!ctx.workspace.registry.command(Build.id)) return;
            const run = ctx.runtime.run(Build, { project });
            if (await endsFirst(ctx.workspace, run)) return;
            // what stops it from here on is told to the view
            run.catch((e) => views.update(id, { error: failure(e) })).catch(() => {});
          })(action);
        },
      },
    }),
  ];
};
