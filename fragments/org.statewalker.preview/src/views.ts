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
  type ProjectData,
  Projects,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { Build, outputFolder } from "@statewalker/fragment.build/api";
import { ProjectChanges, StatFile } from "@statewalker/system.files/api";
import { PREVIEW_PANEL, PREVIEW_TYPE, previewView, sessionName } from "./api.js";
import { TEXTS } from "./texts.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(ctx: Ctx): Promise<Record<string, string>> {
  const entries = Object.entries(TEXTS);
  const texts = await Promise.all(entries.map(([k, english]) => ctx.t(k, english)));
  return Object.fromEntries(entries.map(([k], i) => [k, texts[i] as string]));
}

/** The projects the caller sees. */
async function visible(ctx: Ctx): Promise<ProjectData[]> {
  const { workspace, caller } = ctx;
  if (!workspace.registry.has(Projects.id)) return [];
  return ctx.get(Projects).list(caller ? { caller } : {});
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

/** The view's data for `user`'s preview of `project`, read as the scope's caller. */
export async function dataOf(
  ctx: Ctx,
  user: string,
  project: ProjectData,
): Promise<Record<string, unknown>> {
  const output = `${project.uri}/${outputFolder(project)}`;
  // the preview is the output folder's: a caller who may not read it is refused (404 where it is
  // hidden from them), whatever they see of the project
  if (ctx.caller) ctx.get(Access).assert(output, "read", { caller: ctx.caller });
  const projects = (await visible(ctx)).map((p) => ({ uri: p.uri, name: p.name }));
  const stat = await ctx.runtime
    .run(StatFile, { uri: output })
    .catch(() => ({ exists: false }) as const);
  return {
    project: project.uri,
    name: project.name,
    projects,
    output,
    built: stat.exists,
    session: sessionName(user, project.uri),
    error: "",
  };
}

/** Whether `uri` says which projects there are: a manifest, or its folder. */
const isManifest = (uri: string) => /\/\.project(\/manifest\.json)?$/.test(uri);

/** The open previews per workspace (view id -> its output folder, "" while it shows no project),
 * and the change stream's subscription that moves their `version` on (the output was written) and
 * their `stale` (a project came or went: the panel reads the list again as its member): the
 * runtime's own, shared by every member's preview, so it reaches the change stream and the views
 * as the runtime. */
const open = new WeakMap<Workspace, Map<string, string>>();

function watch(workspace: Workspace, id: string, output: string) {
  let views = open.get(workspace);
  if (!views) {
    views = new Map();
    open.set(workspace, views);
    if (workspace.registry.has(ProjectChanges.id)) {
      const known = views;
      workspace.require(ProjectChanges).subscribe((batch) => {
        const projects = batch.uris.some(isManifest);
        for (const [view, at] of known) {
          const written = !!at && batch.uris.some((u) => u === at || u.startsWith(`${at}/`));
          // a folder above the project moved away or was removed, and the project with it
          const gone = !!at && batch.uris.some((u) => at.startsWith(`${u}/`));
          if (!written && !projects && !gone) continue;
          workspace
            .require(Views)
            .update(view, {
              ...(written ? { version: batch.seq, built: true } : {}),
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
  if (!name && !(await visible(ctx)).length) {
    const surfaceId = await views.open({ id, type: PREVIEW_TYPE, params: user ? { user } : {} });
    await views.update(id, { project: "", name: "", projects: [], built: false, error: "" });
    watch(ctx.workspace, id, "");
    return surfaceId;
  }
  const project = await projectFor(ctx, name);
  const surfaceId = await views.open({ id, type: PREVIEW_TYPE, params: user ? { user } : {} });
  const data = await dataOf(ctx, user, project);
  await views.update(id, data);
  watch(ctx.workspace, surfaceId, String(data.output));
  return surfaceId;
}

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

export const views = () => {
  const userOf = (object: ActionContext["object"]) =>
    String((object.params as { user?: string } | undefined)?.user ?? "");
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
        const project = await projectFor(ctx, name);
        const data = await dataOf(ctx, userOf(object), project);
        Object.assign(object.data, data);
        watch(ctx.workspace, object.id, String(data.output));
      } catch (e) {
        error = failure(e);
      }
      object.data.error = error;
    };
  return [
    viewType({
      type: PREVIEW_TYPE,
      title: "Preview",
      icon: "play",
      data: [
        "title",
        "labels",
        "project",
        "name",
        "projects",
        "output",
        "built",
        "session",
        "version",
        "stale",
        "error",
      ],
      async load(object, ctx) {
        object.data.labels = await labelsOf(ctx);
        // the tab: the type's title (`views.preview`, translated), with the project's name
        if (object.data.name) object.data.title = `${object.data.title}: ${object.data.name}`;
      },
      components: () => [{ id: "root", component: PREVIEW_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        /** The projects changed: the list again, and the first project where none was shown or the
         * shown one is gone. */
        async projects({ object, ctx }: ActionContext) {
          const seen = await visible(ctx);
          const shown = seen.find((p) => p.uri === object.data.project) ?? seen[0];
          const none = { project: "", name: "", projects: [], output: "", built: false, error: "" };
          const data = shown ? await dataOf(ctx, userOf(object), shown) : none;
          Object.assign(object.data, data);
          watch(ctx.workspace, object.id, String(data.output));
        },
        /** Another project: the view shows it from now on. */
        project: acting(async () => {}),
        /** Builds the project now, as the member (who must be allowed to). */
        build: acting(async (ctx, project) => {
          if (ctx.workspace.registry.command(Build.id)) await ctx.runtime.run(Build, { project });
        }),
      },
    }),
  ];
};
