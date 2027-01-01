// The view of a project's variables and grant (statewalker/statewalker-root#1152): what its scripts
// are given and what they may do. A member's, read as that member, as the Data view is.

import { type Contribution, type Ctx, Views, viewType } from "@statewalker/core.sdk";
import {
  ACCESS_PANEL,
  ACCESS_TYPE,
  accessView,
  ListSources,
  ListVariables,
  ReadGrant,
  RemoveSource,
  RemoveVariable,
  ScriptsChanged,
  SetGrant,
  SetSource,
  SetVariable,
  type SourceKind,
} from "./api.js";
import { scriptProjects } from "./commands.js";
import type { AiGrant } from "./grant.js";
import { TEXTS } from "./texts.js";
import {
  type ActionContext,
  currentOf,
  labelsOf,
  memberOf,
  mineChosen,
  movesOf,
  turned,
  word,
} from "./views.js";

/** The variables and the grant of a project, read as the caller. */
async function read(ctx: Ctx, wanted?: string): Promise<Record<string, unknown>> {
  const projects = (await scriptProjects(ctx)).map(({ uri, name }) => ({ uri, name }));
  const project = (projects.find((p) => p.uri === wanted) ?? projects[0])?.uri;
  const grants = !ctx.caller || ctx.runtime.principal({ caller: ctx.caller }).level === "admin";
  if (!project) {
    const none = { variables: [], sources: [], folder: "", commands: [], offered: [], ai: null };
    return { projects, project: "", ...none, grants };
  }
  const { variables } = await ctx.runtime.run(ListVariables, { project });
  const { sources } = await ctx.runtime.run(ListSources, { project });
  const { grant, offered, ai: used } = await ctx.runtime.run(ReadGrant, { project });
  const { folder = "", commands, ai: allowed } = grant;
  const says = used.asked
    ? await ctx.t("access.ai.used", TEXTS["access.ai.used"], {
        tokens: used.used,
        month: used.month,
      })
    : await ctx.t("access.ai.unasked", TEXTS["access.ai.unasked"]);
  const ai = { ...allowed, says };
  return { projects, project, variables, sources, folder, commands, offered, ai, grants };
}

/** Opens (or brings back) the caller's view. */
export async function showAccess(ctx: Ctx, user: string, project?: string): Promise<string> {
  const views = ctx.get(Views);
  const id = accessView(user);
  const surfaceId = await views.open({ id, type: ACCESS_TYPE, params: user ? { user } : {} });
  await views.update(id, {
    ...(await read(ctx, project)),
    error: "",
    seen: currentOf(ctx, user),
  });
  return surfaceId;
}

export const accessViews = (): Contribution[] => {
  /** Runs an action as the member, then reads the view again as them; a refusal shows as `error`. */
  const acting =
    (act: (ctx: Ctx, project: string, input: Record<string, unknown>) => Promise<unknown>) =>
    async ({ object, input, ctx }: ActionContext) => {
      const { data } = object;
      const given = (input ?? {}) as Record<string, unknown>;
      const project = (await turned(ctx, memberOf(object), given, data.project)) ?? "";
      let error = "";
      try {
        await act(ctx, project, given);
      } catch (e) {
        error = String((e as Error)?.message ?? e);
      }
      Object.assign(data, await read(ctx, project), {
        error,
        seen: currentOf(ctx, memberOf(object)),
      });
    };
  return [
    viewType({
      type: ACCESS_TYPE,
      title: "Scripts' variables and grant",
      icon: "lock",
      on: [ScriptsChanged, mineChosen],
      data: [
        "title",
        "labels",
        "projects",
        "project",
        "variables",
        "sources",
        "folder",
        "commands",
        "offered",
        "ai",
        "grants",
        "error",
        "stale",
        "current",
        "seen",
      ],
      async load(object, ctx) {
        const labels = await labelsOf(ctx);
        object.data.labels = labels;
        object.data.title = labels["access.title"];
        object.data.stale = movesOf(ctx.workspace);
        object.data.current = currentOf(ctx, memberOf(object));
      },
      components: () => [{ id: "root", component: ACCESS_PANEL }],
      actions: {
        /** Reads the view again, on the project given, or (`follow`) the one worked in now. */
        show: acting(async () => {}),
        set: acting((ctx, project, { name, value, secret }) =>
          ctx.runtime.run(SetVariable, {
            project,
            name: String(name ?? ""),
            value: String(value ?? ""),
            secret: secret === true,
          }),
        ),
        remove: acting((ctx, project, { name }) =>
          ctx.runtime.run(RemoveVariable, { project, name: String(name ?? "") }),
        ),
        connect: acting((ctx, project, { name, kind, address, protocol, header, key, writes }) =>
          ctx.runtime.run(SetSource, {
            project,
            name: String(name ?? ""),
            // the command says what it can't be
            kind: kind as SourceKind,
            ...(word(address) && { address: word(address) }),
            ...(kind === "database" && { protocol: protocol as "libsql" }),
            ...(word(header) && { header: word(header) }),
            ...(word(key) && { key: word(key) }),
            writes: writes === true,
          }),
        ),
        disconnect: acting((ctx, project, { name }) =>
          ctx.runtime.run(RemoveSource, { project, name: String(name ?? "") }),
        ),
        grant: acting((ctx, project, { folder, commands, ai }) =>
          ctx.runtime.run(SetGrant, {
            project,
            ...(word(folder) && { folder: word(folder) }),
            commands: Array.isArray(commands) ? commands.map(String) : [],
            // the command says what it can't be
            ...(ai ? { ai: ai as AiGrant } : {}),
          }),
        ),
      },
    }),
  ];
};
