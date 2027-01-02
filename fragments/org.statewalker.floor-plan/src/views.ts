// The plan as a model in three dimensions: an editor's view of a `.drawing` file under Open With….
// Its surface holds the bodies, worked out anew when the drawing changes; the page draws them.

import { changeWhen, declare, isFailed, provide, type View, viewType } from "@statewalker/core.sdk";
import { Editor, editorRef, watchesOwn } from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import {
  ID as DRAWINGS,
  DrawingChanged,
  type DrawingObject,
  Drawings,
  EXTENSION,
  type Listed,
  MAX_ROWS,
  ReadDrawing,
} from "@statewalker/fragment.drawing/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID, PLAN_MODEL } from "./api.js";
import { type Solid, solidsOf } from "./plan.js";

const Model = declare(ID).adapter<View<ViewRef>>("model");
export const MODEL = Model.id;

/** What the page is given. */
export interface PlanModel {
  title: string;
  solids: readonly Solid[];
  /** Why there is nothing to see. */
  problem: string;
  /** What is said where the browser can't draw it. */
  failed: string;
}

export const views = () => [
  provide(Model, {
    level: "resource",
    extensions: [EXTENSION],
    title: "Plan in 3D",
    view: Editor,
    priority: 1,
    create: (resource) => ({ open: async () => editorRef(MODEL, resource.uri) }),
  }),
  viewType({
    type: MODEL,
    icon: "box",
    data: ["title", "solids", "problem", "failed"],
    on: [changeWhen(DrawingChanged, ({ file }, { uri }) => file === uri)],
    watches: watchesOwn,
    async load(object, ctx) {
      const { uri } = object.params;
      const objects: DrawingObject[] = [];
      let problem = "";
      for (let from = 0; ; from += MAX_ROWS) {
        const read = await ctx.get(Drawings).read(uri, { from, rows: MAX_ROWS });
        if (isFailed(read)) {
          const { code, data } = read["~failed"];
          // in the words of the drawings themselves
          const t = await ctx.get(L10n).translator(DRAWINGS);
          const english = ReadDrawing.errors?.[code as "not-found"]?.description ?? code;
          problem = t(`error.${code}`, english, data as Record<string, string>);
          break;
        }
        const { objects: some, total } = read as Listed;
        objects.push(...some.map(({ object }) => object));
        if (from + MAX_ROWS >= total) break;
      }
      const solids = solidsOf(objects);
      if (!problem && !solids.length)
        problem = await ctx.t(
          "model.empty",
          "This drawing has no walls. Draw some with the tool Wall.",
        );
      const model: PlanModel = {
        title: ctx.workspace.resource(uri).path,
        solids,
        problem,
        failed: await ctx.t("model.failed", "This browser can't show the plan in 3D."),
      };
      Object.assign(object.data, model);
    },
    components: () => [{ id: "root", component: PLAN_MODEL }],
  }),
];
