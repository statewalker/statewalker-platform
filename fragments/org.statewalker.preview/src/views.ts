// The preview view (statewalker/statewalker-root#859): a member's (`params.user`, the runtime's
// view hub serves it to that member alone), its data filled as that member: the projects they
// see, and whether the shown project's output folder holds anything they may read. Its `load`
// runs as the runtime and sets only the labels. When the change stream touches the output folder
// (a build wrote it), the view's `version` moves on and its panel reloads the frame: the runtime
// says only when, the page reads the files as its member.

import { AuthError } from "@statewalker/core.app-runtime/access";
import {
  Access,
  type CommandScope,
  type ProjectData,
  Projects,
  Views,
  viewType,
  type Workspace,
} from "@statewalker/core.kernel";
import { Build, outputFolder } from "@statewalker/fragment.build/api";
import { ProjectChanges, StatFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, PREVIEW_PANEL, PREVIEW_TYPE, previewView, sessionName } from "./api.js";
import { TEXTS } from "./texts.js";

const failure = (e: unknown) => String((e as Error)?.message ?? e);

/** Every text of the client half, in the interface language. */
export async function labelsOf(workspace: Workspace): Promise<Record<string, string>> {
  const t = await workspace.require(L10n).translator(ID);
  return Object.fromEntries(Object.entries(TEXTS).map(([k, english]) => [k, t(k, english)]));
}

/** The projects the caller sees. */
async function visible(scope: CommandScope): Promise<ProjectData[]> {
  const { workspace, caller } = scope;
  if (!workspace.registry.has(Projects.id)) return [];
  return workspace.require(Projects).list(caller ? { caller } : {});
}

/** The project a name or URI names among those the caller sees (a 404 else); none named, the
 * first. */
export async function projectFor(scope: CommandScope, name?: string): Promise<ProjectData> {
  const projects = await visible(scope);
  const wanted = name?.replace(/\/+$/, "");
  const found = wanted ? projects.find((p) => p.name === wanted || p.uri === wanted) : projects[0];
  if (!found) throw new AuthError(404, wanted ? `No project "${wanted}"` : "No project to preview");
  return found;
}

/** The view's data for `user`'s preview of `project`, read as the scope's caller. */
export async function dataOf(
  scope: CommandScope,
  user: string,
  project: ProjectData,
): Promise<Record<string, unknown>> {
  const output = `${project.uri}/${outputFolder(project)}`;
  // the preview is the output folder's: a caller who may not read it is refused (404 where it is
  // hidden from them), whatever they see of the project
  if (scope.caller)
    scope.workspace.require(Access).assert(output, "read", { caller: scope.caller });
  const projects = (await visible(scope)).map((p) => ({ uri: p.uri, name: p.name }));
  const stat = await scope.runtime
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

/** The open previews per workspace (view id -> its output folder), and the change stream's
 * subscription that moves their `version` on. */
const open = new WeakMap<Workspace, Map<string, string>>();

function watch(workspace: Workspace, id: string, output: string) {
  let views = open.get(workspace);
  if (!views) {
    views = new Map();
    open.set(workspace, views);
    if (workspace.registry.has(ProjectChanges.id)) {
      const known = views;
      workspace.require(ProjectChanges).subscribe((batch) => {
        for (const [view, at] of known) {
          if (!batch.uris.some((u) => u === at || u.startsWith(`${at}/`))) continue;
          workspace
            .require(Views)
            .update(view, { version: batch.seq, built: true })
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
export async function showPreview(scope: CommandScope, user: string, name?: string) {
  const views = scope.workspace.require(Views);
  const id = previewView(user);
  if (!name && !(await visible(scope)).length) {
    await views.open({ id, type: PREVIEW_TYPE, params: user ? { user } : {} });
    await views.update(id, { project: "", name: "", projects: [], built: false, error: "" });
    return id;
  }
  const project = await projectFor(scope, name);
  await views.open({ id, type: PREVIEW_TYPE, params: user ? { user } : {} });
  const data = await dataOf(scope, user, project);
  await views.update(id, data);
  watch(scope.workspace, id, String(data.output));
  return id;
}

type ActionContext = Parameters<NonNullable<Parameters<typeof viewType>[0]["actions"]>[string]>[0];

export const views = () => {
  const userOf = (object: ActionContext["object"]) =>
    String((object.params as { user?: string } | undefined)?.user ?? "");
  /** Runs an action as the member, then reads the view again as them; a refusal shows as
   * `error`. */
  const acting =
    (
      fn: (
        scope: CommandScope,
        project: string,
        input: Record<string, unknown>,
      ) => Promise<unknown>,
    ) =>
    async ({ object, input, scope }: ActionContext) => {
      const given = (input ?? {}) as Record<string, unknown>;
      const name = String(given.project ?? object.data.project ?? "");
      let error = "";
      try {
        await fn(scope, name, given);
        const project = await projectFor(scope, name);
        const data = await dataOf(scope, userOf(object), project);
        Object.assign(object.data, data);
        watch(scope.workspace, object.id, String(data.output));
      } catch (e) {
        error = failure(e);
      }
      object.data.error = error;
    };
  return [
    viewType({
      type: PREVIEW_TYPE,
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
        "error",
      ],
      async load(object, { workspace }) {
        const labels = await labelsOf(workspace);
        object.data.labels = labels;
        object.data.title = object.data.name
          ? `${labels["view.title"]}: ${object.data.name}`
          : labels["view.title"];
      },
      components: () => [{ id: "root", component: PREVIEW_PANEL }],
      actions: {
        refresh: acting(async () => {}),
        /** Another project: the view shows it from now on. */
        project: acting(async () => {}),
        /** Builds the project now, as the member (who must be allowed to). */
        build: acting(async (scope, project) => {
          if (scope.workspace.registry.command(Build.id))
            await scope.runtime.run(Build, { project });
        }),
      },
    }),
  ];
};
