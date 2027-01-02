// Floor plans in drawings: walls and doors as kinds of objects that org.statewalker.drawing knows
// nothing of (src/plan.ts), and the plan in three dimensions (src/views.ts, client/model.tsx).

import { Access, command, defineFragment, fail, nameOf, provide } from "@statewalker/core.sdk";
import { EXTENSION, NewDrawing, ObjectKinds } from "@statewalker/fragment.drawing/api";
import {
  FileActions,
  FileContent,
  OpenResource,
  ProjectFiles,
} from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { HelpSource } from "@statewalker/system.workbench/api";
import { DOOR, DoorProps, ID, NewPlan, PLAN_MODEL, ShowPlan, WALL, WallProps } from "./api.js";
import { planHelp } from "./help.js";
import { complete } from "./plan.js";
import { MODEL, views } from "./views.js";

/** What a plan begins with: a room, and a door in its front. */
const ROOM = [
  ...(
    [
      [0, 0, 400, 0],
      [400, 0, 0, 300],
      [400, 300, -400, 0],
      [0, 300, 0, -300],
    ] as const
  ).map(([x, y, dx, dy]) => ({
    ...{ do: "create" as const, kind: WALL, x, y },
    props: { from: { x: 0, y: 0 }, to: { x: dx, y: dy } },
  })),
  { do: "create" as const, kind: DOOR, x: 200, y: 300 },
];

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
    command(
      NewPlan,
      async (ctx, { folder }) => {
        const made = await ctx.command(NewDrawing).settle({
          ...(folder !== undefined && { folder }),
          name: await ctx.t("new.name", "Floor plan"),
          steps: ROOM,
        });
        if ("error" in made) return fail(NewPlan, "no-place", { reason: made.error.message });
        return { file: made.value.file };
      },
      { menu: { menu: "file", group: "new", order: 6, icon: "brick-wall" } },
    ),
    provide(FileActions, {
      level: "workspace",
      create: (workspace) => ({
        async offer([uri, ...others], { caller }) {
          if (!uri || others.length) return [];
          const t = await workspace.require(L10n).translator(ID);
          const { mount, path } = workspace.resource(uri);
          const its = mount.get(ProjectFiles);
          if (!path || (await its?.files.stats(`/${path}`))?.kind === "directory") {
            const may = caller ? workspace.require(Access).of({ caller })(uri) : "admin";
            return its && !its.readOnly && (may === "write" || may === "admin")
              ? [
                  {
                    title: t("action.new", "New Floor Plan"),
                    icon: "brick-wall",
                    group: "new" as const,
                    command: NewPlan.id,
                    args: { folder: uri },
                  },
                ]
              : [];
          }
          if (!isDrawing(uri)) return [];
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
