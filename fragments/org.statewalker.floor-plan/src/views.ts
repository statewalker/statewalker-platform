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
import { modelOf, type Solid } from "./plan.js";

const Model = declare(ID).adapter<View<ViewRef>>("model");
export const MODEL = Model.id;

/** What the page is given. */
export interface PlanModel {
  title: string;
  solids: readonly Solid[];
  /** Why there is nothing to see. */
  problem: string;
  /** What of the drawing is not in the model. */
  left: string;
  /** What is said where the browser can't draw it. */
  failed: string;
  labels: Record<keyof typeof LABELS, string>;
}

/** The model's buttons, and how its keys are told to who doesn't see it. */
export const LABELS = {
  keys: "{name}. The arrow keys turn it, + and - bring it closer and farther, Home shows all of it.",
  turnLeft: "Turn Left",
  turnRight: "Turn Right",
  above: "From Above",
  closer: "Closer",
  farther: "Farther",
  whole: "The Whole Plan",
} as const;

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
    data: ["title", "solids", "problem", "left", "failed", "labels"],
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
      const { solids, doors, shapes } = modelOf(objects);
      if (!problem && !solids.length)
        problem = await ctx.t(
          "model.empty",
          "This drawing has no walls. Draw some with the tool Wall.",
        );
      const count = (n: number, key: string, english: string) =>
        n ? [ctx.t(key, english, { count: n })] : [];
      const what = await Promise.all([
        ...count(doors, "model.doors", "doors that stand in no wall ({count})"),
        ...count(shapes, "model.shapes", "other shapes ({count})"),
      ]);
      // the plan itself is the tab beside it
      const title = `${ctx.workspace.resource(uri).path} (3D)`;
      const labels = await Promise.all(
        Object.entries(LABELS).map(async ([key, english]) => [
          key,
          await ctx.t(`model.${key}`, english, { name: title }),
        ]),
      );
      const model: PlanModel = {
        title,
        solids,
        problem,
        left: what.length
          ? await ctx.t(
              "model.left",
              "Not shown here: {what}. The model has walls, the doors in them, and filled rectangles as floors.",
              { what: what.join(", ") },
            )
          : "",
        labels: Object.fromEntries(labels),
        failed: await ctx.t("model.failed", "This browser can't show the plan in 3D."),
      };
      Object.assign(object.data, model);
    },
    components: () => [{ id: "root", component: PLAN_MODEL }],
  }),
];
