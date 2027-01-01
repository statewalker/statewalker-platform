// From a sentence to a project (statewalker/statewalker-root#1235): a template's project, its page,
// and a chat that is asked the sentence. And the page that asks a person for it.

import { type Ctx, fail, Projects, Views, viewType } from "@statewalker/core.sdk";
import { ListTemplates, NewProject } from "@statewalker/fragment.build/api";
import { AskNew } from "@statewalker/fragment.chat/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import type { MissingModel } from "@statewalker/system.agents/api";
import { missingModel, modelMoves } from "@statewalker/system.agents/no-model";
import { Workbench } from "@statewalker/system.workbench/api";
import { Make, START_PANEL, START_TYPE, startView } from "./api.js";
import { nameOf } from "./naming.js";
import { whose } from "./projects.js";

/** The start page's data. */
export interface StartModel {
  templates: { id: string; title: string; description: string }[];
  /** The template that is chosen before the person chooses. */
  usual: string;
  examples: string[];
  /** Why no agent would answer, and what the person can do about it. */
  missing: MissingModel | null;
  labels: Record<string, string>;
}

/** The template of an application with a page, where there is one: else the first. */
const USUAL = "org.statewalker.build-modules/app";
const usualOf = (templates: { id: string }[]) =>
  (templates.find((t) => t.id === USUAL) ?? templates[0])?.id ?? "";

type Asked = { text: string; template?: string; name?: string; uri?: string };

/** The project of `asked`, under a name that is free unless the caller gave one. */
async function projectFrom(ctx: Ctx, { text, template, name, uri }: Asked) {
  const { templates } = await ctx.runtime.run(ListTemplates, {});
  const from = template ?? usualOf(templates);
  const wanted = name?.trim() ?? nameOf(text);
  for (let n = 1; ; n++) {
    try {
      const made = await ctx.runtime.run(NewProject, {
        name: n === 1 ? wanted : `${wanted}-${n}`,
        template: from,
        ...(uri ? { uri } : {}),
      });
      if ("project" in made) return made;
      throw new Error("The project was not made");
    } catch (e) {
      const { code, data } = e as { code?: string; data?: Record<string, string> };
      if (code === "exists") continue;
      if (code === "no-template")
        return fail(Make, code, { template: from, templates: data?.templates ?? "" });
      if (code === "not-a-name") return fail(Make, code, { name: wanted });
      if (code === "no-storage") return fail(Make, code, {});
      throw e;
    }
  }
}

export async function make(ctx: Ctx, asked: Asked) {
  const { registry } = ctx.workspace;
  // asked before anything is made: a project nobody works on is not what was wanted
  const missing = await missingModel(ctx);
  if (missing) return fail(Make, "no-model", missing);
  const { project, template } = await projectFrom(ctx, asked);
  const user = whose(ctx);
  // the agent is told which project its person works in
  if (registry.has(Workbench.id)) ctx.get(Workbench).workOn(project, user);
  if (registry.command(ShowPreview.id)) {
    const { surfaceId } = await ctx.runtime.run(ShowPreview, { project });
    if (registry.has(Workbench.id))
      ctx.get(Workbench).focus(surfaceId, {
        user,
        ...(ctx.page ? { page: ctx.page } : {}),
      });
  }
  const { id, surfaceId } = await ctx.runtime.run(AskNew, { text: asked.text.trim() });
  ctx.get(Views).close(startView(user));
  return { project, template, chat: id, surfaceId };
}

/** Whether the caller is one to ask what they want to make: they may write, and see no project. */
async function isNewHere(ctx: Ctx): Promise<boolean> {
  const user = whose(ctx);
  if (user && ctx.runtime.member(user).level === "read") return false;
  if (!ctx.workspace.registry.has(Projects.id)) return false;
  return !(await ctx.get(Projects).list(ctx.caller ? { caller: ctx.caller } : {})).length;
}

export async function showStart(ctx: Ctx, { empty }: { empty?: boolean }) {
  const user = whose(ctx);
  if (empty && !(await isNewHere(ctx))) {
    // one left open from before there was a project
    ctx.get(Views).close(startView(user));
    return {};
  }
  const surfaceId = await ctx.get(Views).open({
    id: startView(user),
    type: START_TYPE,
    params: user ? { user } : {},
  });
  return { surfaceId };
}

export const startPage = viewType({
  type: START_TYPE,
  title: "Start",
  icon: "message-square",
  place: { zone: "main" },
  on: modelMoves(),
  data: ["templates", "usual", "examples", "missing", "labels"],
  async load({ data, params }, ctx) {
    const { templates } = await ctx.runtime.run(ListTemplates, {});
    const t = ctx.t;
    Object.assign(data, {
      templates,
      usual: usualOf(templates),
      examples: [
        await t("start.errands", "A list of errands that my family shares"),
        await t("start.habits", "A habit tracker with a week of checkboxes"),
        await t("start.recipes", "A page that keeps my recipes and finds them by an ingredient"),
      ],
      missing: (await missingModel(ctx, String(params?.user ?? ""))) ?? null,
      labels: {
        title: await t("start.title", "What do you want to make?"),
        placeholder: await t("start.placeholder", "Say it in a sentence or two"),
        send: await t("start.send", "Make it"),
        making: await t("start.making", "Making the project…"),
        template: await t("start.template", "Starts from"),
        examples: await t("start.examples", "For example"),
        own: await t("start.own", "New Project…"),
        ownWhy: await t("start.ownWhy", "You can also begin without the assistant:"),
      },
    } satisfies StartModel);
  },
  components: () => [{ id: "root", component: START_PANEL }],
});
