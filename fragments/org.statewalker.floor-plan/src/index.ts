// Floor plans in drawings: walls and doors as kinds of objects that org.statewalker.drawing knows
// nothing of (src/plan.ts), and the plan in three dimensions (src/views.ts, client/model.tsx).

import { command, defineFragment, fail, nameOf, provide } from "@statewalker/core.sdk";
import { EXTENSION, ObjectKinds } from "@statewalker/fragment.drawing/api";
import { FileActions, FileContent, OpenResource } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DOOR, DoorProps, ID, PLAN_MODEL, ShowPlan, WALL, WallProps } from "./api.js";
import { planHelp } from "./help.js";
import { complete } from "./plan.js";
import { MODEL, views } from "./views.js";

const isDrawing = (file: string) => file.toLowerCase().endsWith(EXTENSION);

export default defineFragment({
  id: ID,
  title: "Floor Plans",
  requires: [L10n],
  client: { source: "../client/client.tsx", components: [PLAN_MODEL] },
  contributes: [
    provide(ObjectKinds, {
      level: "workspace",
      create: () => ({
        kinds: {
          [WALL]: {
            title: "Wall",
            props: WallProps,
            tool: { icon: "brick-wall", makes: "from-to" as const },
          },
          [DOOR]: {
            title: "Door",
            props: DoorProps,
            tool: { icon: "door-open", makes: "at" as const },
          },
        },
        complete,
      }),
    }),
    ...views(),
    command(ShowPlan, async (ctx, { file }) => {
      const name = { file: nameOf(file) };
      if (!isDrawing(file)) return fail(ShowPlan, "not-a-drawing", name);
      if (!(await ctx.workspace.resource(file).require(FileContent).exists()))
        return fail(ShowPlan, "not-found", name);
      const { surfaceId } = await ctx.command(OpenResource)({ uri: file, editor: MODEL });
      return { surfaceId };
    }),
    provide(FileActions, {
      level: "workspace",
      create: (workspace) => ({
        async offer([uri, ...others]) {
          if (!uri || others.length || !isDrawing(uri)) return [];
          const t = await workspace.require(L10n).translator(ID);
          return [
            {
              title: t("action.show", "Show in 3D"),
              icon: "box",
              group: "open",
              command: ShowPlan.id,
              args: { file: uri },
            },
          ];
        },
      }),
    }),
    provide(HelpSource, { level: "workspace", create: () => ({ help: () => planHelp }) }),
  ],
});
